"""Components (FFmpeg, libmpv): « à jour » vs « mise à jour disponible », no download when already up to date."""
import pytest

from medialab import component_updates as cu, components
from medialab.config import paths
from medialab.events import bus

OLD, NEW = "n8.1-3-gabc-20260101", "n9.0.2-14-gebafaee10a-20260928"


@pytest.fixture(autouse=True)
def clean_state():
    f = paths().data / "components-state.json"
    f.unlink(missing_ok=True)
    yield
    f.unlink(missing_ok=True)


def test_catalog_is_iptv_only():
    assert set(components.SPECS) == {"ffmpeg", "mpv"}


def test_compare_versions():
    # FFmpeg: the daily rebuild of the same release branch is not a new version
    assert cu.compare("ffmpeg", NEW, "9.0") == "up_to_date"
    assert cu.compare("ffmpeg", OLD, "9.0") == "update_available"
    assert cu.compare("ffmpeg", "N-121000-gdeadbeef-20260101", "9.0") == "unknown"
    assert cu.compare("ffmpeg", None, "9.0") == "unknown"


def _items(**over):
    base = {"id": "ffmpeg", "name": "FFmpeg", "installed": True, "version": OLD}
    base.update(over)
    return [base]


def test_annotate_uses_last_check_and_pins():
    data = cu.load()
    data["latest"] = {"ffmpeg": "9.0"}
    data["checked_at"] = "2026-11-09T10:00:00+00:00"
    cu._save(data)
    it = cu.annotate(_items())[0]
    assert it["state"] == "update_available" and it["latest"] == "9.0"
    assert it["checked_at"] == "2026-11-09T10:00:00+00:00"
    assert cu.annotate(_items(version=NEW))[0]["state"] == "up_to_date"
    # pinned components are up to date as soon as they are installed
    pinned = cu.annotate([{"id": "mpv", "name": "mpv", "installed": True, "version": cu.PINNED["mpv"]}])[0]
    assert pinned["state"] == "up_to_date" and pinned["pinned"]
    assert cu.annotate([{"id": "mpv", "name": "mpv", "installed": False}])[0]["state"] == "missing"
    # never checked: we do not pretend to know
    cu._save({"checked_at": None, "latest": {}, "installed": {}, "notified": {}})
    assert cu.annotate(_items())[0]["state"] == "unknown"


def test_check_notifies_once_per_version(monkeypatch):
    monkeypatch.setattr(cu, "fetch_latest", lambda cid, c: {"ffmpeg": "9.0"}[cid])
    seen = []
    bus.add_listener(lambda ev: ev["type"] == "component_updates" and seen.append(ev["data"]))
    items = _items()
    cu.check(force=True, items=items)
    cu.check(force=True, items=items)
    assert len(seen) == 1 and seen[0]["items"][0]["latest"] == "9.0"
    st = cu.load()
    assert st["latest"]["ffmpeg"] == "9.0" and st["checked_at"]
    assert not cu.due(st)  # next automatic check in 12 h


def test_check_offline_keeps_previous_date(monkeypatch):
    import httpx

    def boom(cid, c):
        raise httpx.ConnectError("offline")
    cu._save({"checked_at": "2026-11-01T10:00:00+00:00", "latest": {"ffmpeg": "9.0"}, "installed": {}, "notified": {}})
    monkeypatch.setattr(cu, "fetch_latest", boom)
    st = cu.check(force=True, items=_items(version=NEW))
    assert st["checked_at"] == "2026-11-01T10:00:00+00:00" and st["latest"]["ffmpeg"] == "9.0"
    assert set(st["errors"]) == {"ffmpeg"}


def test_install_skips_up_to_date_component(monkeypatch):
    calls = []
    monkeypatch.setattr(components, "_install_ffmpeg", lambda: calls.append("download"))
    monkeypatch.setattr(components, "is_installed", lambda cid: True)
    cu._save({"checked_at": "2026-11-01T10:00:00+00:00", "latest": {"ffmpeg": "9.0"}, "installed": {}, "notified": {}})
    monkeypatch.setattr(components, "status", lambda: cu.annotate(_items(version=NEW)))
    events = []
    bus.add_listener(lambda ev: ev["type"] == "component" and events.append(ev["data"]))
    r = components.install("ffmpeg")
    assert r["state"] == "up_to_date" and calls == []
    assert events[-1]["state"] == "up_to_date"
    components.install("ffmpeg", force=True)  # repair on request
    assert calls == ["download"]
