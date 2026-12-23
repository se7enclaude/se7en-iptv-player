"""Serveur Xtream de démonstration pour développer l'interface (aucun vrai service, aucun vrai contenu).

Un gros catalogue inventé (titres générés, affiches dessinées à la volée) : assez pour juger l'accueil, les carrousels
et la fluidité avec plus de 20 000 entrées.

    backend\\.venv\\Scripts\\python backend\\tests\\demo_server.py [film.mkv [direct.ts]]   # http://127.0.0.1:8799, demo / s3cret
"""
from __future__ import annotations

import base64
import colorsys
import hashlib
import io
import json
import sys
import time
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from PIL import Image, ImageDraw, ImageFont

USER, PASS = "demo", "s3cret"
PORT = int(__import__("os").environ.get("DEMO_PORT", "8799"))  # autre port si 8799 est pris
BASE = f"http://127.0.0.1:{PORT}"
DEAD = "100013"  # ce film-là ne répond jamais (404)
SLOW = ("100015", "100016")
PROVIDER_DELAY = 1.5  # secondes avant la réponse aux fiches (films, séries)  # fournisseur lent ; le second se fige après quelques secondes de film

LIVE_CATS = ["Généralistes", "Info", "Sport", "Cinéma", "Séries", "Jeunesse", "Documentaires", "Musique", "Régions",
             "Belgique", "Suisse", "Canada", "Royaume-Uni", "Allemagne", "Espagne", "Italie", "Portugal", "Maghreb",
             "Afrique", "États-Unis", "Sport 4K", "Événements", "Cuisine", "Voyage", "Nature", "Histoire", "Sciences",
             "Mode de vie", "Jeux", "Radio"]
FILM_CATS = ["Nouveautés", "Action", "Aventure", "Comédie", "Drame", "Thriller", "Science-fiction", "Fantastique", "Horreur",
             "Policier", "Romance", "Animation", "Famille", "Documentaire", "Guerre", "Western", "Histoire", "Musical",
             "Biopic", "Cinéma français", "Cinéma asiatique", "Classiques", "4K", "Courts métrages", "Sport"]
SERIES_CATS = ["Nouveautés", "Drame", "Comédie", "Policier", "Science-fiction", "Fantastique", "Thriller", "Animation",
               "Jeunesse", "Documentaire", "Séries françaises", "Séries coréennes", "Mini-séries", "Téléréalité", "Classiques"]

A = ["La Nuit", "Le Dernier", "L'Ombre", "Les Enfants", "Le Secret", "La Route", "Le Silence", "Les Héritiers", "Le Chant",
     "La Promesse", "Le Voyage", "Les Gardiens", "L'Été", "Le Mystère", "La Légende", "Le Retour", "Les Larmes", "L'Appel",
     "La Chute", "Le Souffle", "Les Braises", "Le Pacte", "La Traque", "L'Éveil", "Le Mirage"]
B = ["des Faucons", "de Brumeval", "du Nord", "des Marées", "d'Argent", "du Phare", "des Collines", "de Minuit", "du Désert",
     "des Cendres", "d'Hiver", "du Fleuve", "des Étoiles", "de Verre", "du Corbeau", "des Sables", "de l'Aube", "du Loup",
     "des Orages", "d'Émeraude", "du Vent", "des Géants", "de Pierre", "du Rivage", "des Ombres"]
PLOT = ("Quand un événement inattendu bouleverse sa vie tranquille, une personne ordinaire doit faire un choix qui changera "
        "tout. Entre loyauté et vérité, elle découvre que ceux qu'elle croyait connaître cachent bien des secrets.")


def title(i: int) -> str:
    t = f"{A[i % len(A)]} {B[(i * 7 + i // len(A)) % len(B)]}"
    return t if i < len(A) * len(B) else f"{t} {i // (len(A) * len(B)) + 1}"


def make_app(channels: int = 3000, films: int = 15000, series: int = 3000, media: dict[str, Path] | None = None) -> FastAPI:
    app = FastAPI()
    media = media or {}
    now = int(time.time())
    live_cats = [{"category_id": str(100 + i), "category_name": n} for i, n in enumerate(LIVE_CATS)]
    film_cats = [{"category_id": str(200 + i), "category_name": n} for i, n in enumerate(FILM_CATS)]
    series_cats = [{"category_id": str(300 + i), "category_name": n} for i, n in enumerate(SERIES_CATS)]
    chans = [{"num": i + 1, "name": f"{LIVE_CATS[i % len(LIVE_CATS)]} {i // len(LIVE_CATS) + 1}", "stream_id": str(10000 + i),
              "stream_icon": f"{BASE}/img/logo/{i}.png", "epg_channel_id": f"ch{i}.demo" if i < 400 else None,
              "category_id": str(100 + i % len(LIVE_CATS)), "tv_archive": 1 if i % 9 == 0 else 0,
              "tv_archive_duration": "7" if i % 9 == 0 else None, "added": str(now - i)} for i in range(channels)]
    vods = [{"stream_id": 100000 + i, "name": title(i), "stream_icon": f"{BASE}/img/poster/{i}.jpg",
             "rating": str(round(5 + (i * 37 % 45) / 10, 1)), "category_id": str(200 + (i * 13) % len(FILM_CATS)),
             "container_extension": "mp4", "added": now - i * 600, "year": str(2025 - i % 40)} for i in range(films)]
    sers = [{"series_id": 500000 + i, "name": title(i * 3 + 11), "cover": f"{BASE}/img/poster/{900000 + i}.jpg",
             "backdrop_path": [f"{BASE}/img/backdrop/{900000 + i}.jpg"], "category_id": str(300 + (i * 7) % len(SERIES_CATS)),
             "plot": PLOT, "rating": round(6 + (i * 29 % 35) / 10, 1), "releaseDate": f"{2025 - i % 25}-03-01",
             "last_modified": str(now - i * 900)} for i in range(series)]

    def ok(req: Request) -> bool:
        return req.query_params.get("username") == USER and req.query_params.get("password") == PASS

    @app.get("/player_api.php")
    def api(request: Request):
        if not ok(request):
            return JSONResponse({"user_info": {"auth": 0}})
        q = request.query_params
        a = q.get("action")
        if a is None:
            body = {"user_info": {"username": USER, "password": PASS, "auth": 1, "status": "Active",
                                  "exp_date": str(now + 200 * 86400), "is_trial": "0", "active_cons": "0",
                                  "max_connections": "2", "allowed_output_formats": ["m3u8", "ts"]},
                    "server_info": {"url": "127.0.0.1", "port": str(PORT), "server_protocol": "http",
                                    "timezone": "Europe/Paris", "timestamp_now": now}}
        elif a == "get_live_categories":
            body = live_cats
        elif a == "get_live_streams":
            body = chans
        elif a == "get_vod_categories":
            body = film_cats
        elif a == "get_vod_streams":
            body = vods
        elif a == "get_vod_info":
            time.sleep(PROVIDER_DELAY)  # un vrai fournisseur met souvent une à deux secondes à répondre
            i = int(q.get("vod_id") or 100000) - 100000
            body = {"info": {"plot": PLOT, "duration_secs": str(5400 + i % 3000), "duration": "01:42:00", "cast": "Camille Aubrac, Noé Valmont, Inès Kerbrat",
                             "director": "Lou Ferrand", "genre": FILM_CATS[(i * 13) % len(FILM_CATS)], "rating": "7.1",
                             "releasedate": f"{2025 - i % 40}-06-12", "backdrop_path": [f"{BASE}/img/backdrop/{i}.jpg"]},
                    "movie_data": {"stream_id": q.get("vod_id"), "container_extension": "mp4"}}
        elif a == "get_series_categories":
            body = series_cats
        elif a == "get_series":
            body = sers
        elif a == "get_series_info":
            time.sleep(PROVIDER_DELAY)
            sid = int(q.get("series_id") or 0)
            body = {"info": {"name": title((sid - 500000) * 3 + 11), "plot": PLOT, "cast": "Camille Aubrac, Noé Valmont", "genre": "Drame"},
                    "episodes": {str(s): [{"id": str(sid * 100 + s * 20 + e), "episode_num": e, "title": f"Chapitre {e}",
                                           "container_extension": "mp4", "info": {"duration": "00:42:00", "plot": PLOT,
                                                                                  "movie_image": f"{BASE}/img/still/{sid + s * 20 + e}.jpg"}}
                                          for e in range(1, 9)] for s in (1, 2, 3)}}
        elif a in ("get_short_epg", "get_simple_data_table"):
            base = now - now % 3600 - 3 * 3600
            body = {"epg_listings": [{"id": str(k), "title": base64.b64encode(f"Émission {k}".encode()).decode(),
                                      "description": base64.b64encode(PLOT.encode()).decode(), "start_timestamp": str(base + k * 3600),
                                      "stop_timestamp": str(base + (k + 1) * 3600)} for k in range(8)]}
        else:
            body = []
        return PlainTextResponse(json.dumps(body), media_type="application/json")

    @app.get("/xmltv.php")
    def xml(request: Request):
        if not ok(request):
            return Response(status_code=403)
        base = now - now % 3600 - 12 * 3600
        names = ["Le journal", "Le grand film", "Magazine", "Série du soir", "Documentaire", "Le direct", "Météo", "Jeu"]
        parts = ['<?xml version="1.0" encoding="UTF-8"?><tv>']
        epg = [c for c in chans if c["epg_channel_id"]]
        parts += [f'<channel id="{c["epg_channel_id"]}"><display-name>{c["name"]}</display-name></channel>' for c in epg]
        for n, c in enumerate(epg):
            for k in range(36):
                s, e = time.gmtime(base + k * 3600), time.gmtime(base + (k + 1) * 3600)
                parts.append(f'<programme start="{time.strftime("%Y%m%d%H%M%S", s)} +0000" stop="{time.strftime("%Y%m%d%H%M%S", e)} +0000" '
                             f'channel="{c["epg_channel_id"]}"><title>{names[(n + k) % len(names)]}</title><desc>{PLOT}</desc></programme>')
        parts.append("</tv>")
        return Response("".join(parts).encode(), media_type="application/xml")

    @app.get("/img/{kind}/{name}")
    def img(kind: str, name: str):
        data = picture(kind, name.split(".")[0])
        return Response(data, media_type="image/png" if kind == "logo" else "image/jpeg", headers={"Cache-Control": "max-age=86400"})

    def slow_file(f: Path, request: Request | None, stall: bool):
        """Un fournisseur lent : 1,5 s avant de répondre, débit juste suffisant ; ``stall`` : plus rien après 3 s de film."""
        size = f.stat().st_size
        start = 0
        rng = (request.headers.get("range") if request else "") or ""
        if rng.startswith("bytes="):
            start = int(rng[6:].split("-")[0] or 0)

        def body():
            time.sleep(1.5)
            sent = 0
            with f.open("rb") as fh:
                fh.seek(start)
                while True:
                    chunk = fh.read(64 * 1024)
                    if not chunk:
                        return
                    yield chunk
                    sent += len(chunk)
                    if stall and sent > 4_000_000:
                        time.sleep(120)
                    time.sleep(0.05)  # ~1,3 Mo/s
        from fastapi.responses import StreamingResponse
        return StreamingResponse(body(), status_code=206 if rng else 200, media_type="video/x-matroska",
                                 headers={"Accept-Ranges": "bytes", "Content-Length": str(size - start),
                                          **({"Content-Range": f"bytes {start}-{size - 1}/{size}"} if rng else {})})

    def serve(kind: str, user: str, pw: str, name: str = "", request: Request | None = None):
        if user != USER or pw != PASS:
            return Response(status_code=403)
        if name.split(".")[0] == DEAD:  # un flux mort, pour voir la reconnexion puis le message d'erreur
            return Response(status_code=404)
        f = media.get(kind)
        if f and name.split(".")[0] in SLOW:
            return slow_file(f, request, stall=name.split(".")[0] == SLOW[1])
        return FileResponse(f) if f else Response(status_code=404)

    @app.get("/live/{user}/{pw}/{name}")
    def live(user: str, pw: str, name: str):
        return serve("live", user, pw, name)

    @app.get("/timeshift/{user}/{pw}/{minutes}/{start}/{name}")
    def replay(user: str, pw: str, minutes: str, start: str, name: str):
        return serve("live", user, pw, name)

    @app.get("/streaming/timeshift.php")
    def replay_php(request: Request):
        q = request.query_params
        return serve("live", q.get("username") or "", q.get("password") or "", q.get("stream") or "")

    @app.get("/movie/{user}/{pw}/{name}")
    def movie(user: str, pw: str, name: str, request: Request):
        return serve("movie", user, pw, name, request)

    @app.get("/series/{user}/{pw}/{name}")
    def episode(user: str, pw: str, name: str):
        return serve("movie", user, pw)

    return app


def _font(size: int):
    for name in ("arialbd.ttf", "segoeuib.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


@lru_cache(maxsize=4096)
def picture(kind: str, key: str) -> bytes:
    """Affiche (2:3), fond (16:9), image d'épisode ou logo de chaîne : un dégradé et le titre, rien de réel."""
    h = int(hashlib.md5(f"{kind}{key}".encode()).hexdigest(), 16)
    hue = (h % 360) / 360
    c1 = tuple(int(v * 255) for v in colorsys.hls_to_rgb(hue, 0.34, 0.55))
    c2 = tuple(int(v * 255) for v in colorsys.hls_to_rgb((hue + 0.12) % 1, 0.1, 0.5))
    w, hh = {"poster": (400, 600), "backdrop": (1280, 720), "still": (640, 360), "logo": (320, 180)}.get(kind, (400, 600))
    n = int(key) if key.isdigit() else 0
    if kind == "logo":
        im = Image.new("RGBA", (w, hh), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((70, 30, 250, 150), 28, fill=c1 + (255,))
        text = LIVE_CATS[n % len(LIVE_CATS)][:2].upper() + str(n // len(LIVE_CATS) + 1)
        d.text((160, 90), text, font=_font(54), fill="white", anchor="mm")
        buf = io.BytesIO()
        im.save(buf, "PNG")
        return buf.getvalue()
    im = Image.new("RGB", (w, hh))
    d = ImageDraw.Draw(im)
    for y in range(hh):
        t = y / hh
        d.line([(0, y), (w, y)], fill=tuple(int(c1[k] + (c2[k] - c1[k]) * t) for k in range(3)))
    d.ellipse((w * 0.45, -hh * 0.2, w * 1.25, hh * 0.55), fill=tuple(min(255, int(v * 1.35)) for v in c1))
    if kind == "poster":
        name = title(n if n < 900000 else (n - 900000) * 3 + 11)
        words, lines, cur = name.split(), [], ""
        for word in words:
            if len(cur) + len(word) > 11 and cur:
                lines.append(cur)
                cur = word
            else:
                cur = f"{cur} {word}".strip()
        lines.append(cur)
        y = hh - 60 - 46 * len(lines)
        for ln in lines:
            d.text((28, y), ln.upper(), font=_font(40), fill="white")
            y += 46
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=82)
    return buf.getvalue()


if __name__ == "__main__":
    # demo_server.py [film.mkv [direct.ts]] : les fichiers servis pour tous les films / toutes les chaînes
    import uvicorn
    film = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    live = Path(sys.argv[2]) if len(sys.argv) > 2 else film
    uvicorn.run(make_app(media={"live": live, "movie": film} if film else None), host="127.0.0.1", port=PORT, log_level="warning")
