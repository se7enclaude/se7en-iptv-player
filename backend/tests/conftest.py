import os
import sys
import tempfile
from pathlib import Path

# Isolated data dir for the whole test session (must be set before importing medialab).
_TMP = tempfile.mkdtemp(prefix="medialab-test-")
os.environ["MEDIALAB_DATA_DIR"] = _TMP
os.environ["SE7ENIPTVPLAYER_DATA_DIR"] = _TMP  # le nom lu par config.paths()
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402


@pytest.fixture(scope="session")
def data_dir() -> Path:
    return Path(_TMP)


def _find_ffmpeg() -> str | None:
    """FFmpeg for the media tests: $SE7EN_TEST_FFMPEG, the user's se7en install, the build, or PATH."""
    import glob
    import shutil
    cands = [os.environ.get("SE7EN_TEST_FFMPEG", "")]
    local = os.environ.get("LOCALAPPDATA", "")
    cands += glob.glob(os.path.join(local, "MediaLab", "components", "ffmpeg", "**", "ffmpeg.exe"), recursive=True)
    root = Path(__file__).resolve().parents[2]
    cands += glob.glob(str(root / "dist" / "se7en" / "bin" / "ffmpeg" / "**" / "ffmpeg.exe"), recursive=True)
    cands.append(shutil.which("ffmpeg") or "")
    for c in cands:
        if c and Path(c).is_file() and Path(c).with_name("ffprobe" + Path(c).suffix).is_file():
            return c
    return None


FFMPEG = _find_ffmpeg()


@pytest.fixture
def ffmpeg_bin():
    if not FFMPEG:
        pytest.skip("FFmpeg not available")
    from medialab import components
    components.set_overrides(ffmpeg=FFMPEG)
    return FFMPEG


@pytest.fixture(scope="session", autouse=True)
def _clean_vault():
    """Les tests rangent leurs faux identifiants dans le Gestionnaire d'identifiants, sous un nom propre à leur dossier
    de données : on les retire à la fin (ceux de l'appli installée ne sont jamais touchés)."""
    yield
    from medialab import security
    from medialab.stream.store import vault_prefix
    assert vault_prefix() != "se7en IPTV Player:"
    for name in security.vault_list(vault_prefix()):
        security.vault_delete(name)
