# PyInstaller spec — builds dist/se7en-iptv-player/ (one folder, the desktop app).
# Run from the repo root:  backend\.venv\Scripts\pyinstaller packaging\medialab.spec --noconfirm
import os
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, collect_submodules, copy_metadata

ROOT = Path(SPECPATH).parent
BACKEND = ROOT / "backend"
DIST_UI = ROOT / "frontend" / "dist"
assert (DIST_UI / "index.html").exists(), "Build the UI first: cd frontend && npm run build"

hidden = (
    collect_submodules("uvicorn")
    + collect_submodules("medialab")
    + collect_submodules("websockets")
    + ["webview.platforms.edgechromium", "webview.platforms.winforms", "clr", "multipart", "mpv", "cryptography", "tzdata"]
)
datas = [(str(DIST_UI), "frontend/dist")]
datas += collect_data_files("webview")
datas += collect_data_files("certifi")
datas += collect_data_files("tzdata")  # fuseaux horaires (replay à l'heure du serveur), absents de Windows
datas += [(str(BACKEND / "medialab" / "stream" / "fonts"), "medialab/stream/fonts")]  # polices du bandeau du lecteur
datas += [(str(BACKEND / "medialab" / "stream" / "remote.html"), "medialab/stream")]  # page de la télécommande (téléphone)
binaries = []

common = dict(pathex=[str(BACKEND)], hiddenimports=hidden, datas=datas, binaries=binaries,
              excludes=["tkinter.test", "torch", "matplotlib", "yt_dlp", "gallery_dl", "onnxruntime", "anthropic", "curl_cffi"])

a_app = Analysis([str(ROOT / "packaging" / "launcher.py")], **common)

pyz_app = PYZ(a_app.pure)

icon = str(ROOT / "packaging" / "icon.ico")
exe_app = EXE(pyz_app, a_app.scripts, [], exclude_binaries=True, name="se7en-iptv-player",
              console=bool(os.environ.get("MEDIALAB_CONSOLE")), icon=icon,
              version=None, upx=False)

coll = COLLECT(exe_app, a_app.binaries, a_app.datas,
               name="se7en-iptv-player", upx=False)
