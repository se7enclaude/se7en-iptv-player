"""Local API protection and at-rest encryption of sensitive data.

* The API only listens on 127.0.0.1 and every request must carry the random
  per-session token (header ``X-MediaLab-Token`` or ``?token=`` for WebSocket /
  media URLs). This stops other web pages open in a browser from driving the
  local API (CSRF / DNS-rebinding), since they cannot know the token.
* Cookies files are encrypted with Windows DPAPI (bound to the current Windows
  user). Passwords are never requested nor stored.
"""
from __future__ import annotations

import ctypes
import hmac
import json
import os
import secrets
import sys
from ctypes import wintypes
from pathlib import Path

from .config import paths

TOKEN_HEADER = "X-MediaLab-Token"


def generate_token() -> str:
    return secrets.token_urlsafe(32)


def tokens_equal(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and hmac.compare_digest(a, b)


def write_session_file(port: int, token: str, shell: bool = True) -> Path:
    """Lets local integrations (CLI, After Effects script) find the running API. ``shell``: the se7en app
    with its window (a server / dev instance is not "se7en already open")."""
    p = paths().session
    p.write_text(json.dumps({"port": port, "token": token, "pid": os.getpid(), "shell": shell}), "utf-8")
    return p


def clear_session_file() -> None:
    try:
        paths().session.unlink()
    except OSError:
        pass


def read_session_file() -> dict | None:
    try:
        return json.loads(paths().session.read_text("utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


# ----------------------------------------------------------------- DPAPI
class _Blob(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]


def _blob(data: bytes) -> _Blob:
    buf = ctypes.create_string_buffer(data, len(data))
    return _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))


_ENTROPY = b"MediaLab-cookies-v1"


def protect(data: bytes) -> bytes:
    if sys.platform != "win32":
        raise RuntimeError("Encrypted storage is only implemented with Windows DPAPI")
    out = _Blob()
    ent = _blob(_ENTROPY)
    if not ctypes.windll.crypt32.CryptProtectData(
        ctypes.byref(_blob(data)), None, ctypes.byref(ent), None, None, 0x1, ctypes.byref(out)
    ):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)


def unprotect(data: bytes) -> bytes:
    if sys.platform != "win32":
        raise RuntimeError("Encrypted storage is only implemented with Windows DPAPI")
    out = _Blob()
    ent = _blob(_ENTROPY)
    if not ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(_blob(data)), None, ctypes.byref(ent), None, None, 0x1, ctypes.byref(out)
    ):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)


# ----------------------------------------------------------------- Gestionnaire d'identifiants Windows
# Les mots de passe des abonnements et les adresses M3U (qui contiennent souvent les identifiants) vivent dans le
# Gestionnaire d'identifiants de Windows (« Informations d'identification génériques »), jamais dans un fichier.
class _FILETIME(ctypes.Structure):
    _fields_ = [("lo", wintypes.DWORD), ("hi", wintypes.DWORD)]


class _CREDENTIAL(ctypes.Structure):
    _fields_ = [("Flags", wintypes.DWORD), ("Type", wintypes.DWORD), ("TargetName", wintypes.LPWSTR),
                ("Comment", wintypes.LPWSTR), ("LastWritten", _FILETIME), ("CredentialBlobSize", wintypes.DWORD),
                ("CredentialBlob", ctypes.POINTER(ctypes.c_char)), ("Persist", wintypes.DWORD),
                ("AttributeCount", wintypes.DWORD), ("Attributes", ctypes.c_void_p), ("TargetAlias", wintypes.LPWSTR),
                ("UserName", wintypes.LPWSTR)]


_CRED_GENERIC, _CRED_PERSIST_LOCAL = 1, 2
VAULT_MAX = 2560  # taille maximale d'un secret (CRED_MAX_CREDENTIAL_BLOB_SIZE)


def _advapi():
    if sys.platform != "win32":
        raise OSError("Le Gestionnaire d'identifiants n'existe que sous Windows")
    a = ctypes.WinDLL("advapi32", use_last_error=True)
    a.CredWriteW.argtypes = [ctypes.POINTER(_CREDENTIAL), wintypes.DWORD]
    a.CredWriteW.restype = wintypes.BOOL
    a.CredReadW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(ctypes.POINTER(_CREDENTIAL))]
    a.CredReadW.restype = wintypes.BOOL
    a.CredDeleteW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD]
    a.CredDeleteW.restype = wintypes.BOOL
    a.CredEnumerateW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD),
                                 ctypes.POINTER(ctypes.POINTER(ctypes.POINTER(_CREDENTIAL)))]
    a.CredEnumerateW.restype = wintypes.BOOL
    a.CredFree.argtypes = [ctypes.c_void_p]
    return a


def vault_write(target: str, secret: bytes, username: str = "", comment: str = "") -> None:
    """Écrit (ou remplace) un secret. Lève OSError s'il est trop long ou si Windows refuse."""
    if len(secret) > VAULT_MAX:
        raise OSError("Secret trop long pour le Gestionnaire d'identifiants")
    a = _advapi()
    buf = ctypes.create_string_buffer(secret, len(secret))
    cred = _CREDENTIAL(Type=_CRED_GENERIC, TargetName=target, Comment=comment or None, CredentialBlobSize=len(secret),
                       CredentialBlob=ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)), Persist=_CRED_PERSIST_LOCAL,
                       UserName=username or None)
    if not a.CredWriteW(ctypes.byref(cred), 0):
        raise ctypes.WinError(ctypes.get_last_error())


def vault_read(target: str) -> bytes | None:
    """Le secret, ou None s'il n'existe pas (ou plus)."""
    try:
        a = _advapi()
    except OSError:
        return None
    ptr = ctypes.POINTER(_CREDENTIAL)()
    if not a.CredReadW(target, _CRED_GENERIC, 0, ctypes.byref(ptr)):
        return None
    try:
        return ctypes.string_at(ptr.contents.CredentialBlob, ptr.contents.CredentialBlobSize)
    finally:
        a.CredFree(ptr)


def vault_delete(target: str) -> None:
    try:
        _advapi().CredDeleteW(target, _CRED_GENERIC, 0)
    except OSError:
        pass


def vault_list(prefix: str) -> list[str]:
    """Les noms des secrets qui commencent par ``prefix``."""
    try:
        a = _advapi()
    except OSError:
        return []
    count, arr = wintypes.DWORD(), ctypes.POINTER(ctypes.POINTER(_CREDENTIAL))()
    if not a.CredEnumerateW(prefix + "*", 0, ctypes.byref(count), ctypes.byref(arr)):
        return []
    try:
        return [arr[i].contents.TargetName for i in range(count.value)]
    finally:
        a.CredFree(arr)
