"""External components: detection, one-click install and updates.

Components are resolved in this order:
  1. explicit path in Settings › Advanced
  2. bundled next to the executable:   <app>/bin/<component>/...
  3. installed by Media Lab:           <data>/components/<component>/...
  4. system PATH

All downloads come from the projects' official GitHub releases over HTTPS and
are verified against the published SHA-256 checksums when the project
publishes them.
"""
from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import sys
import threading
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import httpx

from .config import app_root, paths
from .errors import MediaLabError
from .events import bus
from .logging_setup import get_logger

log = get_logger("app")

CREATE_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
EXE = ".exe" if sys.platform == "win32" else ""


@dataclass
class ComponentSpec:
    id: str
    name: str
    description: str
    binaries: tuple[str, ...]
    required_for: str
    optional: bool = False


SPECS: dict[str, ComponentSpec] = {
    "ffmpeg": ComponentSpec("ffmpeg", "FFmpeg", "Enregistrements et replay enregistré", ("ffmpeg", "ffprobe"), "stream"),
    "mpv": ComponentSpec("mpv", "Lecteur vidéo (libmpv)", "Le moteur qui lit les chaînes, films et séries (fourni avec l'appli)",
                         (), "stream"),
}

_settings_overrides: dict[str, str] = {}
_cache: dict[str, str | None] = {}
_install_lock = threading.Lock()


def set_overrides(ffmpeg: str = "") -> None:
    _settings_overrides.update({"ffmpeg": ffmpeg})
    _cache.clear()


def _search_dirs(component: str) -> list[Path]:
    from .config import shared_data_dirs
    bundled, mine = app_root() / "bin" / component, paths().components / component
    shared = [d / "components" / component for d in shared_data_dirs()]
    # A newer copy installed by « Mettre à jour » wins over the one shipped with the app.
    from . import component_updates
    if component_updates.installed_by_se7en(component) and mine.exists():
        return [mine, bundled, *shared]
    return [bundled, mine, *shared]


def _find_in(root: Path, filename: str, depth: int = 4) -> Path | None:
    if not root.exists():
        return None
    direct = root / filename
    if direct.is_file():
        return direct
    for dirpath, dirnames, filenames in os.walk(root):
        if Path(dirpath).relative_to(root).parts.__len__() > depth:
            dirnames[:] = []
            continue
        if filename in filenames:
            return Path(dirpath) / filename
    return None


def find_binary(binary: str) -> str | None:
    if binary in _cache and (_cache[binary] is None or Path(_cache[binary]).exists()):
        return _cache[binary]
    result: str | None = None
    override = _settings_overrides.get(binary if binary != "ffprobe" else "ffmpeg", "")
    if override:
        p = Path(override)
        if p.is_dir():
            p = p / f"{binary}{EXE}"
        elif binary == "ffprobe":
            p = p.with_name(f"ffprobe{EXE}")
        if p.is_file():
            result = str(p)
    if not result:
        component = next((c for c, s in SPECS.items() if binary in s.binaries), binary)
        for d in _search_dirs(component):
            found = _find_in(d, f"{binary}{EXE}")
            if found:
                result = str(found)
                break
    if not result:
        result = shutil.which(binary)
    _cache[binary] = result
    return result


def require(binary: str) -> str:
    path = find_binary(binary)
    if not path:
        comp = "ffmpeg" if binary in ("ffmpeg", "ffprobe") else binary
        raise MediaLabError(
            "ffmpeg_missing" if comp == "ffmpeg" else "component_missing",
            f"{binary} is not installed.",
            "Install it from Settings › Components (one click).",
            False,
            extra={"component": comp},
        )
    return path


def ffmpeg_dir() -> str | None:
    p = find_binary("ffmpeg")
    return str(Path(p).parent) if p else None


def _version_of(binary_path: str, args: list[str], pattern: str) -> str | None:
    try:
        out = subprocess.run([binary_path, *args], capture_output=True, text=True, timeout=15,
                             creationflags=CREATE_NO_WINDOW, errors="replace")
        m = re.search(pattern, (out.stdout or "") + (out.stderr or ""))
        return m.group(1) if m else "installed"
    except (OSError, subprocess.SubprocessError):
        return None


def status() -> list[dict]:
    items = []
    ff = find_binary("ffmpeg")
    fp = find_binary("ffprobe")
    items.append({
        **_spec_dict("ffmpeg"),
        "installed": bool(ff and fp),
        "path": ff,
        "version": _version_of(ff, ["-version"], r"ffmpeg version (\S+)") if ff else None,
    })
    from .stream.player import mpv_dir
    md = mpv_dir()
    items.append({**_spec_dict("mpv"), "installed": bool(md), "path": str(md) if md else None,
                  "version": "shinchiro 20261021" if md else None})
    from . import component_updates
    return component_updates.annotate(items)


def _spec_dict(cid: str) -> dict:
    s = SPECS[cid]
    return {"id": s.id, "name": s.name, "description": s.description,
            "required_for": s.required_for, "optional": s.optional}


# -------------------------------------------------------------- installers
GITHUB_API = "https://api.github.com/repos/{repo}/releases/latest"


def _client() -> httpx.Client:
    return httpx.Client(follow_redirects=True, timeout=httpx.Timeout(30, read=120),
                        headers={"User-Agent": "MediaLab-ComponentManager"})


_progress_cb: Callable[[int, int], None] | None = None  # set by install() while it holds the lock
_last_digest: dict[str, str] = {}  # SHA-256 of the last file downloaded for each component


def _download(url: str, dest: Path, cid: str, progress: Callable[[int, int], None] | None = None) -> str:
    """Stream ``url`` to ``dest``; returns the SHA-256 of the file."""
    progress = progress or _progress_cb
    dest.parent.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha256()
    tmp = dest.with_suffix(dest.suffix + ".part")
    with _client() as c, c.stream("GET", url) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length") or 0)
        done = 0
        with open(tmp, "wb") as f:
            for chunk in r.iter_bytes(1 << 20):
                f.write(chunk)
                h.update(chunk)
                done += len(chunk)
                bus.publish("component", {"id": cid, "state": "downloading", "downloaded": done, "total": total})
                if progress:
                    progress(done, total)
    os.replace(tmp, dest)
    _last_digest[cid] = h.hexdigest()
    return h.hexdigest()


def _checksum_from(text: str, filename: str) -> str | None:
    for line in text.splitlines():
        parts = line.strip().split()
        if len(parts) >= 2 and parts[-1].lstrip("*") == filename:
            return parts[0].lower()
    return None


def _extract(zip_path: Path, target: Path) -> None:
    if target.exists():
        shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as z:
        for member in z.infolist():
            # Zip-slip protection
            dest = (target / member.filename).resolve()
            if not str(dest).startswith(str(target.resolve())):
                raise MediaLabError("bad_archive", "Downloaded archive contains unsafe paths.")
        z.extractall(target)


def is_installed(cid: str) -> bool:
    if cid == "ffmpeg":
        return bool(find_binary("ffmpeg") and find_binary("ffprobe"))
    if cid == "mpv":
        from .stream.player import mpv_dir
        return mpv_dir() is not None
    spec = SPECS.get(cid)
    return bool(spec and spec.binaries and all(find_binary(b) for b in spec.binaries))


def ensure(cid: str, progress: Callable[[int, int], None] | None = None) -> bool:
    """Install a missing component on demand (waits if another install is running).

    Returns True when the component is available afterwards. Never raises for
    network problems: callers decide whether the component is mandatory.
    """
    if is_installed(cid):
        return True
    try:
        install(cid, progress=progress, wait=True)
    except MediaLabError as e:
        log.warning("On-demand install of %s failed: %s", cid, e.message)
    _cache.clear()
    return is_installed(cid)


def install(cid: str, progress: Callable[[int, int], None] | None = None, wait: bool = False,
            force: bool = False) -> dict:
    """Install a missing component, or update one whose newer version is known.

    A component that is already up to date is never downloaded again (``force`` overrides it,
    e.g. to repair a broken copy).
    """
    global _progress_cb
    if cid not in SPECS:
        raise MediaLabError("unknown_component", f"Unknown component {cid}")
    if not force and is_installed(cid):
        current = next((s for s in status() if s["id"] == cid), None)
        if current and current.get("state") in ("up_to_date", "restart_required"):
            bus.publish("component", {"id": cid, "state": "up_to_date", "version": current.get("version")})
            log.info("Component %s already up to date (%s): nothing downloaded", cid, current.get("version"))
            return current
    if not _install_lock.acquire(blocking=wait, timeout=1800 if wait else -1):
        raise MediaLabError("busy", "Another component is being installed.", "Wait for it to finish.", True)
    if wait and is_installed(cid):  # installed by whoever held the lock
        _install_lock.release()
        return next(s for s in status() if s["id"] == cid)
    _progress_cb = progress
    try:
        bus.publish("component", {"id": cid, "state": "starting"})
        log.info("Installing component %s", cid)
        {"ffmpeg": _install_ffmpeg, "mpv": _install_mpv}[cid]()
        _cache.clear()
        ver = next((s.get("version") for s in status() if s["id"] == cid), None)
        from . import component_updates
        component_updates.record_install(cid, ver, _last_digest.get(cid))
        _cache.clear()
        bus.publish("component", {"id": cid, "state": "installed", "version": ver})
        log.info("Component %s installed (%s)", cid, ver)
        return next(s for s in status() if s["id"] == cid)
    except MediaLabError as e:
        bus.publish("component", {"id": cid, "state": "failed", "error": e.to_dict()})
        raise
    except Exception as e:  # network / zip errors
        log.exception("Component %s install failed", cid)
        err = MediaLabError("component_install_failed", f"Could not install {SPECS[cid].name}.",
                            "Check your internet connection and retry.", True, str(e))
        bus.publish("component", {"id": cid, "state": "failed", "error": err.to_dict()})
        raise err from e
    finally:
        _progress_cb = None
        _install_lock.release()


def _install_ffmpeg() -> None:
    with _client() as c:
        rel = c.get(GITHUB_API.format(repo="BtbN/FFmpeg-Builds")).json()
    assets = {a["name"]: a["browser_download_url"] for a in rel.get("assets", [])}
    # Newest *release branch* GPL build (NVENC/QSV/AMF, zimg, libplacebo included), "shared" flavour:
    # ffmpeg + ffprobe share their DLLs (~150 MB on disk instead of ~480 MB).
    release = sorted((n for n in assets if re.fullmatch(r"ffmpeg-n[\d.]+-latest-win64-gpl-shared-[\d.]+\.zip", n)),
                     key=lambda n: [int(x) for x in re.findall(r"\d+", n.split("-gpl-shared-")[1])], reverse=True)
    name = release[0] if release else "ffmpeg-master-latest-win64-gpl-shared.zip"
    if name not in assets:
        raise MediaLabError("component_install_failed", "No FFmpeg build found for Windows x64.")
    zip_path = paths().temp / name
    digest = _download(assets[name], zip_path, "ffmpeg")
    sums_url = assets.get("checksums.sha256")
    if sums_url:
        with _client() as c:
            expected = _checksum_from(c.get(sums_url).text, name)
        if expected and expected != digest:
            raise MediaLabError("checksum_mismatch", "FFmpeg download is corrupted (checksum mismatch).",
                                "Retry the installation.", True)
    bus.publish("component", {"id": "ffmpeg", "state": "extracting"})
    target = paths().components / "ffmpeg"
    _extract_members(zip_path, target, lambda rel: rel.startswith("bin/") and not rel.startswith("bin/ffplay")
                     or rel in ("LICENSE.txt",))
    zip_path.unlink(missing_ok=True)


REALCUGAN_URL = ("https://github.com/nihui/realcugan-ncnn-vulkan/releases/download/20220728/"
                 "realcugan-ncnn-vulkan-20220728-windows.zip")
REALCUGAN_SHA = "c6e08d46c11704b1e3a1ada9ddd591cb5005f52f132136c8633ba25def400e01"
RIFE_URL = "https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/rife-ncnn-vulkan-20221029-windows.zip"
RIFE_SHA = "d8e4d772d26cd8006ef0ad0bc82eb191b53c68677d1ae2f42506d74cbbbea606"


def _extract_members(zip_path: Path, target: Path, keep: Callable[[str], bool]) -> None:
    """Extract only the needed files of an archive, flattening its top-level folder."""
    if target.exists():
        shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as z:
        for member in z.infolist():
            parts = member.filename.split("/", 1)
            rel = parts[1] if len(parts) == 2 else parts[0]
            if not rel or member.is_dir() or not keep(rel):
                continue
            dest = (target / rel).resolve()
            if not str(dest).startswith(str(target.resolve())):
                raise MediaLabError("bad_archive", "Downloaded archive contains unsafe paths.")
            dest.parent.mkdir(parents=True, exist_ok=True)
            with z.open(member) as src, open(dest, "wb") as out:
                shutil.copyfileobj(src, out)


def _verified_zip(url: str, sha: str, cid: str) -> Path:
    zip_path = paths().temp / f"{cid}.zip"
    digest = _download(url, zip_path, cid)
    if digest != sha:
        zip_path.unlink(missing_ok=True)
        raise MediaLabError("checksum_mismatch", f"{SPECS[cid].name} download is corrupted (checksum mismatch).",
                            "Retry the installation.", True)
    return zip_path


WHISPER_URL = "https://github.com/ggml-org/whisper.cpp/releases/download/b5130/whisper-blas-bin-x64.zip"
WHISPER_SHA = "55c06d09e8b9b6cfb2b0b47ddedc71803054f0e48be1f41848b3141c06c703a9"
LLAMA_URL = "https://github.com/ggml-org/llama.cpp/releases/download/b11284/llama-b11284-bin-win-vulkan-x64.zip"
LLAMA_SHA = "69c70371c2c9fe3e80859cdbb48596aed3e4265627e470a90d5a9f66dd6779d5"


def _install_mpv() -> None:
    raise MediaLabError("component_install_failed", "Le lecteur vidéo est fourni avec se7en IPTV Player.",
                        "Réinstalle se7en IPTV Player depuis Seventh OS.")


DENO_URL = "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip"


def _sha256_in(text: str) -> str | None:
    """First SHA-256 hex digest in a checksum file (``sha256sum`` or PowerShell ``Get-FileHash`` layout)."""
    m = re.search(r"([0-9a-fA-F]{64})", text or "")
    return m.group(1).lower() if m else None


def _pinned(url: str) -> str:
    """Resolve a ``releases/latest/download`` link to its versioned URL, so the file and its
    checksum always come from the same release."""
    try:
        with httpx.Client(follow_redirects=False, timeout=20, headers={"User-Agent": "MediaLab-ComponentManager"}) as c:
            r = c.head(url)
            loc = r.headers.get("location", "")
            if r.status_code in (301, 302, 307, 308) and "/releases/download/" in loc:
                return loc
    except httpx.HTTPError:
        pass
    return url
