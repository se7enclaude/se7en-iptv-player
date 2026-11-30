"""La fenêtre de l'appli vue de Windows : page transparente au-dessus de la vidéo, plein écran, image dans l'image.

La vidéo (libmpv) est dessinée dans une fenêtre enfant placée *sous* la page web ; la page devient transparente là où
elle n'a rien d'opaque, si bien que les contrôles du lecteur sont de vrais éléments de l'interface, par-dessus l'image.

Le plein écran et l'image dans l'image changent le style et la place de la fenêtre avec Win32 : le plein écran de
pywebview change ``FormBorderStyle``, ce qui recrée la fenêtre et emporte la fenêtre de la vidéo avec elle.
"""
from __future__ import annotations

import ctypes
import sys
import threading
from ctypes import wintypes

from . import APP_NAME, system
from .logging_setup import get_logger

log = get_logger("app")

_u32 = ctypes.WinDLL("user32", use_last_error=True) if sys.platform == "win32" else None
if _u32:
    _u32.FindWindowW.restype = wintypes.HWND
    _u32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
    _u32.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
    _u32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
    _u32.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
    _u32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
    _u32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    _u32.MonitorFromWindow.restype = wintypes.HANDLE
    _u32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
    _u32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
    _u32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    _u32.IsZoomed.argtypes = [wintypes.HWND]
    _u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    _u32.GetDpiForWindow.argtypes = [wintypes.HWND]

GWL_STYLE, GWL_EXSTYLE = -16, -20
WS_CAPTION, WS_THICKFRAME = 0x00C00000, 0x00040000
FRAME = WS_CAPTION | WS_THICKFRAME  # WS_CAPTION comprend WS_BORDER (le trait d'un pixel)
WS_EX_EDGES = 0x00000001 | 0x00000200 | 0x00020000 | 0x00000100  # DLGMODALFRAME, CLIENTEDGE, STATICEDGE, WINDOWEDGE
DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE = 34, 33
DWM_COLOR_NONE, DWM_COLOR_DEFAULT = 0xFFFFFFFE, 0xFFFFFFFF
SWP_NOZORDER, SWP_NOACTIVATE, SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE = 0x0004, 0x0010, 0x0020, 0x0002, 0x0001
HWND_TOPMOST, HWND_NOTOPMOST = wintypes.HWND(-1), wintypes.HWND(-2)

PIP_SIZES = {"s": 400, "m": 560, "l": 760}  # largeur en pixels à 100 % (16:9)


class _MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]


_lock = threading.RLock()
_state: dict = {"mode": "normal", "transparent": False}  # mode : normal | fullscreen | pip


def hwnd() -> int | None:
    """La fenêtre de l'appli, ou None (mode navigateur, tests)."""
    if _u32 is None or system.window is None:
        return None
    return _u32.FindWindowW(None, APP_NAME) or None


def available() -> bool:
    return hwnd() is not None


def mode() -> str:
    return _state["mode"]


def _on_ui(fn) -> None:
    """Exécute ``fn`` sur le fil de la fenêtre (obligatoire pour toucher aux objets WinForms / WebView2)."""
    form = getattr(system.window, "native", None)
    if form is None:
        return
    from System import Action  # noqa: PLC0415 - pythonnet, présent seulement avec la fenêtre
    form.Invoke(Action(fn))


def make_transparent() -> bool:
    """La page web laisse voir ce qui est derrière elle là où elle n'a pas de fond. Une fois pour toutes."""
    with _lock:
        if _state["transparent"]:
            return True
        if not available():
            return False
        try:
            def go() -> None:
                from System.Drawing import Color  # noqa: PLC0415
                system.window.native.browser.webview.DefaultBackgroundColor = Color.Transparent
            _on_ui(go)
            _state["transparent"] = True
            log.info("Web page is now see-through over the video")
        except Exception:  # noqa: BLE001 - ancienne version de WebView2 : on garde les contrôles dessinés par mpv
            log.exception("Could not make the web page transparent")
        return _state["transparent"]


def _monitor(h) -> _MONITORINFO:
    mi = _MONITORINFO()
    mi.cbSize = ctypes.sizeof(_MONITORINFO)
    _u32.GetMonitorInfoW(_u32.MonitorFromWindow(h, 2), ctypes.byref(mi))
    return mi


def _dwm(h, attr: int, value: int) -> None:
    """Réglage du compositeur de Windows 11 (bordure colorée, coins arrondis) ; sans effet sur Windows 10."""
    try:
        v = ctypes.c_uint(value)
        ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(h), attr, ctypes.byref(v), ctypes.sizeof(v))
    except Exception:  # noqa: BLE001
        pass


def _bare(h, on: bool) -> None:
    """Sans le moindre contour : ni le trait blanc que Windows 11 dessine autour des fenêtres, ni les coins arrondis
    (en plein écran, ils laissent voir le bureau dans les angles)."""
    if on:
        _u32.SetWindowLongPtrW(h, GWL_EXSTYLE, _state["exstyle"] & ~WS_EX_EDGES)
    else:
        _u32.SetWindowLongPtrW(h, GWL_EXSTYLE, _state["exstyle"])
    _dwm(h, DWMWA_BORDER_COLOR, DWM_COLOR_NONE if on else DWM_COLOR_DEFAULT)
    _dwm(h, DWMWA_WINDOW_CORNER_PREFERENCE, 1 if on else 0)  # 1 : coins droits, 0 : réglage de Windows


def _remember(h) -> None:
    r = wintypes.RECT()
    zoomed = bool(_u32.IsZoomed(h))
    if zoomed:  # agrandie : on la remettra agrandie, à partir de sa taille normale
        _u32.ShowWindow(h, 9)
    _u32.GetWindowRect(h, ctypes.byref(r))
    _state.update(style=_u32.GetWindowLongPtrW(h, GWL_STYLE), exstyle=_u32.GetWindowLongPtrW(h, GWL_EXSTYLE),
                  rect=(r.left, r.top, r.right - r.left, r.bottom - r.top), zoomed=zoomed)


def _min_size(w: int, h: int) -> None:
    def go() -> None:
        from System.Drawing import Size  # noqa: PLC0415
        system.window.native.MinimumSize = Size(w, h)
    try:
        _on_ui(go)
    except Exception:  # noqa: BLE001
        log.debug("min size", exc_info=True)


def _restore(h) -> None:
    _bare(h, False)
    _u32.SetWindowLongPtrW(h, GWL_STYLE, _state["style"])
    x, y, w, hh = _state["rect"]
    _u32.SetWindowPos(h, HWND_NOTOPMOST, x, y, w, hh, SWP_FRAMECHANGED)
    if _state.get("min"):
        _min_size(*_state.pop("min"))
    if _state.get("zoomed"):
        _u32.ShowWindow(h, 3)


def set_mode(want: str, size: str = "m") -> str:
    """``normal``, ``fullscreen`` (toute la fenêtre sur tout l'écran, sans bordure) ou ``pip`` (petite fenêtre toujours
    devant, dans le coin en bas à droite). Renvoie le mode réellement en place."""
    with _lock:
        h = hwnd()
        if h is None or want == _state["mode"]:
            return _state["mode"]
        try:
            if _state["mode"] != "normal":  # toujours repasser par la fenêtre normale
                _restore(h)
                _state["mode"] = "normal"
            if want == "fullscreen":
                _remember(h)
                m = _monitor(h).rcMonitor
                _u32.SetWindowLongPtrW(h, GWL_STYLE, _state["style"] & ~FRAME)
                _bare(h, True)
                _u32.SetWindowPos(h, wintypes.HWND(0), m.left, m.top, m.right - m.left, m.bottom - m.top,
                                  SWP_FRAMECHANGED | SWP_NOZORDER)
                _state["mode"] = "fullscreen"
            elif want == "pip":
                _remember(h)
                form = system.window.native
                _state["min"] = (int(form.MinimumSize.Width), int(form.MinimumSize.Height))
                _min_size(0, 0)
                work = _monitor(h).rcWork
                scale = (_u32.GetDpiForWindow(h) or 96) / 96
                w = int(PIP_SIZES.get(size, PIP_SIZES["m"]) * scale)
                hh = int(w * 9 / 16)
                margin = int(24 * scale)
                _u32.SetWindowLongPtrW(h, GWL_STYLE, _state["style"] & ~FRAME)
                _bare(h, True)
                _u32.SetWindowPos(h, HWND_TOPMOST, work.right - w - margin, work.bottom - hh - margin, w, hh, SWP_FRAMECHANGED)
                _state["mode"] = "pip"
        except Exception:  # noqa: BLE001
            log.exception("window mode %s", want)
        return _state["mode"]


def drag() -> None:
    """Déplace la fenêtre comme si on la tenait par sa barre de titre (l'image dans l'image n'en a pas)."""
    h = hwnd()
    if h is not None:
        _u32.ReleaseCapture()
        _u32.PostMessageW(h, 0x00A1, 2, 0)  # WM_NCLBUTTONDOWN, HTCAPTION
