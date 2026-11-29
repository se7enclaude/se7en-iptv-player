"""Local API of se7en IPTV Player: system, updates, components, settings, background tasks, logs, events."""
from __future__ import annotations

import asyncio
import shutil
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ValidationError

from . import APP_NAME, __version__, component_updates, components, system
from .config import frontend_dist, is_frozen, is_portable, paths
from .db import Database
from .errors import MediaLabError
from .events import bus
from .jobs.manager import JobManager
from .logging_setup import get_logger, ring, set_debug
from .security import TOKEN_HEADER, tokens_equal
from .settings import SettingsStore
from .updater import updater

log = get_logger("app")


class Services:
    def __init__(self, token: str, shell: bool = False):
        self.token = token
        self.shell = shell
        self.port: int | None = None
        self.settings = SettingsStore()
        self.db = Database()
        self.jobs = JobManager(self.db, self.settings)
        components.set_overrides(self.settings.get().advanced.ffmpeg_path)
        self.settings.on_change(self._on_settings)

    def _on_settings(self, s) -> None:
        set_debug(s.advanced.debug_mode)
        components.set_overrides(s.advanced.ffmpeg_path)
        bus.publish("settings", s.model_dump())


# ------------------------------------------------------------------ bodies
class JobAction(BaseModel):
    value: Any = None


class BulkBody(BaseModel):
    action: str
    kind: str | None = None


class OpenBody(BaseModel):
    path: str
    reveal: bool = False


class PathsBody(BaseModel):
    paths: list[str]


class PickBody(BaseModel):
    kind: str = "media"
    initial: str = ""
    multiple: bool = True


# ------------------------------------------------------------------ app
def create_app(services: Services) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        bus.bind_loop(asyncio.get_running_loop())
        services.jobs.start()
        bus.add_listener(_on_event)
        log.info("%s %s started (portable=%s, frozen=%s, data=%s)", APP_NAME, __version__, is_portable(),
                 is_frozen(), paths().data)
        # (plus de préchargement yt-dlp / encodeurs / Vulkan : inutiles au lecteur IPTV, ils ralentissaient le
        # lancement et le premier zap)
        updater.note_launch()
        if services.shell or is_frozen():
            updater.start_background(_auto_update)
            component_updates.start_background()
        yield
        updater.stop()
        component_updates.stop()
        services.jobs.shutdown()

    def _auto_update() -> bool:
        return services.settings.get().general.auto_update

    def _on_event(ev: dict) -> None:
        if ev["type"] == "notify" and services.shell and not (ev["data"].get("job_kind") == "stream_sync" and ev["data"].get("kind") == "success"):
            system.flash_taskbar()
        if ev["type"] == "update" and ev["data"].get("state") == "available" and _auto_update():
            # Download in the background; it is installed on the next restart (or right away on demand).
            threading.Thread(target=updater.auto_download, daemon=True).start()

    app = FastAPI(title=APP_NAME, version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None)
    app.state.services = services

    # -------------------------------------------------------- security
    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = (request.headers.get("host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost", "testserver"):
            return PlainTextResponse("Forbidden host", status_code=403)
        if request.url.path.startswith("/api/") and request.url.path != "/api/health":
            token = request.headers.get(TOKEN_HEADER) or request.query_params.get("token")
            if not tokens_equal(token, services.token):
                return JSONResponse({"code": "unauthorized", "message": "Missing or invalid session token"}, 401)
        return await call_next(request)

    @app.exception_handler(MediaLabError)
    async def ml_error(_request: Request, exc: MediaLabError):
        return JSONResponse(exc.to_dict(), status_code=422 if exc.code not in ("not_found",) else 404)

    @app.exception_handler(ValidationError)
    async def val_error(_request: Request, exc: ValidationError):
        return JSONResponse({"code": "invalid", "message": "Invalid value", "detail": exc.errors()[:5]}, 422)

    S = services

    # -------------------------------------------------------- system
    @app.get("/api/health")
    async def health():
        return {"ok": True, "app": APP_NAME, "version": __version__}

    @app.get("/api/system/info")
    async def info():
        return {"app": APP_NAME, "version": __version__, "portable": is_portable(), "frozen": is_frozen(),
                "shell": S.shell, "data_dir": str(paths().data), "logs_dir": str(paths().logs),
                "plugins": [], "providers": []}

    @app.post("/api/system/ready")
    async def ui_ready():
        """The interface tells when its first real screen is drawn: the launch time is written to the log."""
        if getattr(S, "ready_in", None) is None:
            import psutil
            S.ready_in = round(time.time() - psutil.Process().create_time(), 2)
            log.info("Interface ready %.2f s after launch", S.ready_in)
        return {"seconds": S.ready_in}

    @app.post("/api/system/open")
    async def open_path(body: OpenBody):
        await run_in_threadpool(system.open_path, body.path, body.reveal)
        return {"ok": True}

    @app.post("/api/shell/open")
    async def shell_open(body: PathsBody):
        """Files given to a second se7en.exe (Explorer "Open with"): shown in the running window."""
        paths = [x for x in body.paths if Path(x).is_file()]
        if paths:
            bus.publish("files_dropped", {"paths": paths, "open": True})
            if system.window is not None:
                try:
                    system.window.restore()
                except Exception:
                    pass
        return {"ok": True, "count": len(paths)}

    @app.post("/api/system/pick-folder")
    async def pick_folder(body: PickBody):
        return {"path": await run_in_threadpool(system.pick_folder, body.initial)}

    @app.post("/api/system/pick-files")
    async def pick_files(body: PickBody):
        return {"paths": await run_in_threadpool(system.pick_files, body.kind, body.initial, body.multiple)}

    @app.post("/api/system/open-data-folder")
    async def open_data(what: str = "data"):
        target = {"logs": paths().logs}.get(what, paths().data)
        target.mkdir(parents=True, exist_ok=True)
        await run_in_threadpool(system.open_path, str(target))
        return {"ok": True}

    @app.post("/api/system/clear-cache")
    async def clear_cache():
        def run():
            freed = 0
            for d in (paths().cache / "previews", paths().thumbnails, paths().temp / "img", paths().temp / "uploads"):
                if d.exists():
                    freed += sum(f.stat().st_size for f in d.rglob("*") if f.is_file())
                    shutil.rmtree(d, ignore_errors=True)
                    d.mkdir(parents=True, exist_ok=True)
            return freed
        return {"freed": await run_in_threadpool(run)}

    # -------------------------------------------------------- updates
    @app.get("/api/update")
    async def update_state():
        return updater.snapshot()

    @app.post("/api/update/check")
    async def update_check():
        return await run_in_threadpool(updater.check, True)

    @app.post("/api/update/seen")
    async def update_seen():
        return updater.seen()

    @app.post("/api/update/download")
    async def update_download():
        threading.Thread(target=updater.download, daemon=True).start()
        return updater.snapshot()

    @app.post("/api/update/install")
    async def update_install():
        running = services.jobs.stats()["running"]
        state = await run_in_threadpool(updater.install)
        system.request_quit(delay=1.0)  # the installer / swap script waits for se7en to close
        return {**state, "paused_jobs": running}

    # -------------------------------------------------------- components
    @app.get("/api/components")
    async def comps():
        return await run_in_threadpool(components.status)

    @app.post("/api/components/check")
    async def check_comps():
        def run():
            component_updates.check(force=True)
            return components.status()
        return await run_in_threadpool(run)

    @app.post("/api/components/{cid}/install")
    async def install_comp(cid: str, force: bool = False):
        def run():
            try:
                components.install(cid, force=force)
            except MediaLabError:
                pass  # already published as a component event
        threading.Thread(target=run, daemon=True).start()
        return {"started": True}

    # -------------------------------------------------------- settings
    @app.get("/api/settings")
    async def get_settings():
        return S.settings.get().model_dump()

    @app.patch("/api/settings")
    async def patch_settings(patch: dict[str, Any]):
        try:
            return S.settings.update(patch).model_dump()
        except ValidationError as e:
            raise MediaLabError("invalid_setting", "One of the values is not valid.", str(e.errors()[0].get("msg")))

    @app.post("/api/settings/reset")
    async def reset_settings(section: str | None = None):
        return S.settings.reset(section).model_dump()

    # -------------------------------------------------------- jobs
    @app.get("/api/jobs")
    async def jobs_list():
        return {"jobs": S.jobs.list(), "stats": S.jobs.stats()}

    @app.get("/api/jobs/{job_id}")
    async def job_get(job_id: str):
        return S.jobs.get(job_id)

    @app.post("/api/jobs/{job_id}/{action}")
    async def job_action(job_id: str, action: str, body: JobAction | None = None):
        v = body.value if body else None
        if action == "pause":
            return S.jobs.pause(job_id)
        if action == "resume":
            return S.jobs.resume(job_id)
        if action == "cancel":
            return S.jobs.cancel(job_id)
        if action == "retry":
            return S.jobs.retry(job_id)
        if action == "remove":
            S.jobs.remove(job_id)
            return {"ok": True}
        if action == "priority":
            return S.jobs.set_priority(job_id, int(v or 0))
        if action == "move":
            return S.jobs.move(job_id, str(v or "up"))
        raise HTTPException(404, "Unknown action")

    @app.post("/api/jobs-bulk")
    async def jobs_bulk(body: BulkBody):
        return {"count": S.jobs.bulk(body.action, body.kind)}


    # -------------------------------------------------------- logs
    @app.get("/api/logs")
    async def logs(since: int = 0, level: str = "debug", category: str = ""):
        return {"entries": ring.snapshot(since, level, category or None)[-2000:]}

    @app.delete("/api/logs")
    async def logs_clear():
        ring.clear()
        return {"ok": True}

    @app.get("/api/logs/export")
    async def logs_export():
        p = paths().logs / "medialab.log"
        if not p.exists():
            return Response("", media_type="text/plain")
        return FileResponse(p, media_type="text/plain", filename="medialab.log")

    # -------------------------------------------------------- events
    @app.websocket("/api/ws")
    async def ws(websocket: WebSocket):
        host = (websocket.headers.get("host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost", "testserver") or \
                not tokens_equal(websocket.query_params.get("token"), S.token):
            await websocket.close(code=4401)
            return
        await websocket.accept()
        q = bus.subscribe()

        async def pump() -> None:
            await websocket.send_json({"type": "hello", "data": {"version": __version__}})
            while True:
                await websocket.send_json(await q.get())

        async def watch_disconnect() -> None:
            # Detect a closed tab/window right away instead of on the next failed send.
            while (await websocket.receive())["type"] != "websocket.disconnect":
                pass

        tasks = [asyncio.create_task(pump()), asyncio.create_task(watch_disconnect())]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            bus.unsubscribe(q)

    # -------------------------------------------------------- se7en IPTV Player
    from .stream import api as stream_api
    stream_api.register(app, S)

    # -------------------------------------------------------- frontend
    dist = frontend_dist()
    if (dist / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{full_path:path}")
        async def spa(full_path: str):
            f = dist / full_path
            if full_path and f.is_file() and dist in f.resolve().parents:
                return FileResponse(f)
            return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
    else:
        @app.get("/")
        async def no_ui():
            return PlainTextResponse("se7en API is running. Build the UI with: cd frontend && npm run build")

    return app

