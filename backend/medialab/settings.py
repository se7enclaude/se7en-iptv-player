"""Typed application settings persisted as JSON (atomic writes)."""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from .config import paths


class GeneralSettings(BaseModel):
    language: Literal["auto", "en", "fr"] = "auto"
    theme: Literal["dark", "light", "system"] = "dark"
    notifications: bool = True
    notification_sound: bool = True
    ui_sounds: bool = True
    sound_volume: int = Field(60, ge=0, le=100)
    startup_page: Literal["home", "live", "guide", "movies", "series", "last"] = "home"
    auto_update: bool = True
    reduce_motion: bool = False
    launch_animation: bool = True
    startup_sound: bool = True


class PrivacySettings(BaseModel):
    clear_temp_on_exit: bool = True


class AdvancedSettings(BaseModel):
    debug_mode: bool = False
    ffmpeg_path: str = ""
    api_port: int = 0  # 0 = random free port


SETTINGS_VERSION = 4


class Settings(BaseModel):
    version: int = SETTINGS_VERSION
    general: GeneralSettings = Field(default_factory=GeneralSettings)
    privacy: PrivacySettings = Field(default_factory=PrivacySettings)
    advanced: AdvancedSettings = Field(default_factory=AdvancedSettings)


def _migrate(data: dict) -> dict:
    """Upgrade settings written by older versions (sections of the former tools are dropped)."""
    v = int(data.get("version") or 1)
    if v < 4:
        # 2.0 : appli IPTV uniquement, interface sombre
        for old in ("download", "ai", "tools", "subtitles"):
            data.pop(old, None)
        g = data.setdefault("general", {})
        g["theme"] = "dark"
        if g.get("startup_page") not in ("home", "live", "guide", "movies", "series", "last"):
            g["startup_page"] = "home"
    data["version"] = SETTINGS_VERSION
    return data


def _deep_merge(base: dict, patch: dict) -> dict:
    out = dict(base)
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


class SettingsStore:
    def __init__(self, path: Path | None = None):
        self.path = path or paths().settings
        self._lock = threading.RLock()
        self._settings = self._load()
        self._listeners: list = []

    def _load(self) -> Settings:
        if self.path.exists():
            try:
                data = _migrate(json.loads(self.path.read_text("utf-8-sig")))
                return Settings.model_validate(data)
            except (ValidationError, json.JSONDecodeError, OSError):
                # Keep a copy of the broken file and start from defaults.
                try:
                    self.path.replace(self.path.with_suffix(".broken.json"))
                except OSError:
                    pass
        return Settings()

    def get(self) -> Settings:
        with self._lock:
            return self._settings

    def save(self) -> None:
        with self._lock:
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(self._settings.model_dump_json(indent=2), "utf-8")
            os.replace(tmp, self.path)

    def update(self, patch: dict[str, Any]) -> Settings:
        with self._lock:
            merged = _deep_merge(self._settings.model_dump(), patch)
            self._settings = Settings.model_validate(merged)  # raises ValidationError
            self.save()
            new = self._settings
        for cb in list(self._listeners):
            cb(new)
        return new

    def reset(self, section: str | None = None) -> Settings:
        with self._lock:
            if section:
                data = self._settings.model_dump()
                data[section] = Settings().model_dump()[section]
                self._settings = Settings.model_validate(data)
            else:
                self._settings = Settings()
            self.save()
            return self._settings

    def on_change(self, cb) -> None:
        self._listeners.append(cb)
