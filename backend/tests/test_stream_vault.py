"""Identifiants des abonnements : dans le Gestionnaire d'identifiants de Windows, jamais dans la base."""
import sqlite3
import sys

import pytest

from medialab import security
from medialab.stream.store import MASK, VAULT, Store, mask_url, vault_prefix

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="Gestionnaire d'identifiants Windows")

PW = "s3cret-Pass!é"
URL = "http://liste.example:8080/get.php?username=alice&password=s3cret&type=m3u_plus"


def raw(store: Store) -> bytes:
    """Tout le fichier de la base (et son journal), pour vérifier qu'aucun secret n'y traîne."""
    store.conn().execute("PRAGMA wal_checkpoint(TRUNCATE)")
    return b"".join(p.read_bytes() for p in store.path.parent.glob(store.path.name + "*"))


def test_prefix_is_isolated_from_the_installed_app():
    assert vault_prefix() != "se7en IPTV Player:" and vault_prefix().startswith("se7en IPTV Player (")


def test_mask_url():
    assert mask_url(URL) == f"http://liste.example{MASK}"
    assert mask_url(r"C:\listes\ma liste.m3u") == r"C:\listes\ma liste.m3u"


def test_xtream_password_lives_in_the_vault(tmp_path):
    s = Store(tmp_path / "s.db")
    a = s.add_account("xtream", "Mon abo", server="http://srv.example", username="alice", password=PW)
    assert a["has_password"] and "password" not in a
    assert s.account(a["id"], with_secret=True)["password"] == PW
    assert s.one("SELECT secret FROM accounts WHERE id=?", (a["id"],))["secret"] == VAULT
    assert security.vault_read(vault_prefix() + a["id"]) is not None
    assert PW.encode() not in raw(s)
    # changement de mot de passe, puis suppression du compte : le secret suit
    s.update_account(a["id"], password="autre-MDP")
    assert s.account(a["id"], with_secret=True)["password"] == "autre-MDP"
    s.update_account(a["id"], name="Renommé")
    assert s.account(a["id"], with_secret=True)["password"] == "autre-MDP"
    s.delete_account(a["id"])
    assert security.vault_read(vault_prefix() + a["id"]) is None


def test_m3u_url_is_masked_in_the_database(tmp_path):
    s = Store(tmp_path / "s.db")
    a = s.add_account("m3u", "Ma liste", m3u_url=URL)
    assert a["m3u_url"] == f"http://liste.example{MASK}" and not a["has_password"]
    assert s.account(a["id"], with_secret=True)["m3u_url"] == URL
    assert b"s3cret" not in raw(s) and b"alice" not in raw(s)
    # le formulaire renvoie l'adresse masquée telle quelle : l'adresse réelle ne bouge pas
    s.update_account(a["id"], m3u_url=a["m3u_url"], name="Ma liste 2")
    assert s.account(a["id"], with_secret=True)["m3u_url"] == URL
    # nouvelle adresse, puis fichier local (plus rien de secret)
    s.update_account(a["id"], m3u_url=URL.replace("alice", "bob"))
    assert "bob" in s.account(a["id"], with_secret=True)["m3u_url"]
    s.update_account(a["id"], m3u_url=r"C:\listes\a.m3u")
    assert s.account(a["id"], with_secret=True)["m3u_url"] == r"C:\listes\a.m3u"
    assert security.vault_read(vault_prefix() + a["id"]) is None
    s.delete_account(a["id"])


def test_old_accounts_are_migrated(tmp_path):
    """Avant la 2.0 : mot de passe chiffré (DPAPI) et adresse M3U en clair dans la base."""
    s = Store(tmp_path / "s.db")
    c = sqlite3.connect(s.path)
    c.execute("INSERT INTO accounts (id, kind, name, server, username, secret, m3u_url, position, created) VALUES"
              " ('old1', 'xtream', 'Ancien', 'http://srv.example', 'alice', ?, '', 1, 0)", (security.protect(PW.encode()),))
    c.execute("INSERT INTO accounts (id, kind, name, m3u_url, position, created) VALUES ('old2', 'm3u', 'Liste', ?, 2, 0)", (URL,))
    c.commit()
    c.close()
    assert s.account("old1", with_secret=True)["password"] == PW  # lisible avant même la migration
    s2 = Store(tmp_path / "s.db")  # au lancement suivant
    assert s2.one("SELECT secret FROM accounts WHERE id='old1'")["secret"] == VAULT
    assert s2.account("old1", with_secret=True)["password"] == PW
    assert s2.account("old2")["m3u_url"] == f"http://liste.example{MASK}"
    assert s2.account("old2", with_secret=True)["m3u_url"] == URL
    assert b"s3cret" not in raw(s2)
    assert s2.migrate_secrets() == 0
    for aid in ("old1", "old2"):
        s2.delete_account(aid)


def test_missing_vault_entry_asks_again(tmp_path):
    """Base copiée sur un autre PC, ou secret effacé à la main : pas de plantage, mot de passe vide."""
    s = Store(tmp_path / "s.db")
    a = s.add_account("xtream", "Mon abo", server="http://srv.example", username="alice", password=PW)
    security.vault_delete(vault_prefix() + a["id"])
    assert s.account(a["id"], with_secret=True)["password"] == ""
    s.delete_account(a["id"])
