"""Base SQLite locale de se7en IPTV Player (<données>/stream.db, mode WAL, une connexion par fil).

Le catalogue (catégories, chaînes, films, séries, épisodes) et le guide sont des copies locales du serveur : l'appli
s'ouvre et cherche instantanément, puis se met à jour en arrière-plan. Les mots de passe sont chiffrés par Windows
(DPAPI). Favoris, historique, reprise et éléments masqués sont rangés par profil.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
import unicodedata
import uuid
from pathlib import Path
from typing import Any, Iterable

from ..config import paths
from ..errors import MediaLabError
from .. import security

SCHEMA = 4
TYPES = ("live", "movie", "series")
ADULT_WORDS = ("adult", "adulte", "xxx", "18+", "+18", "porn", "porno", "sex", "erotic", "érotique", "hot ", "for adults")

DDL = """
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, server TEXT, username TEXT, secret BLOB,
  m3u_url TEXT, epg_url TEXT, output TEXT DEFAULT 'ts', user_agent TEXT DEFAULT '', info TEXT, position INTEGER DEFAULT 0,
  created REAL, synced REAL, epg_synced REAL, counts TEXT);
CREATE TABLE IF NOT EXISTS categories (
  account TEXT, type TEXT, id TEXT, name TEXT, position INTEGER, adult INTEGER DEFAULT 0, PRIMARY KEY (account, type, id));
CREATE TABLE IF NOT EXISTS channels (
  account TEXT, id TEXT, num INTEGER, name TEXT, norm TEXT, logo TEXT, category TEXT, epg_id TEXT,
  archive INTEGER DEFAULT 0, archive_days INTEGER DEFAULT 0, url TEXT, added INTEGER, position INTEGER,
  PRIMARY KEY (account, id));
CREATE INDEX IF NOT EXISTS ch_cat ON channels (account, category, position);
CREATE INDEX IF NOT EXISTS ch_epg ON channels (account, epg_id);
CREATE INDEX IF NOT EXISTS ch_pos ON channels (account, position);
CREATE TABLE IF NOT EXISTS vod (
  account TEXT, id TEXT, name TEXT, norm TEXT, logo TEXT, category TEXT, rating REAL, year INTEGER, added INTEGER,
  ext TEXT, url TEXT, position INTEGER, PRIMARY KEY (account, id));
CREATE INDEX IF NOT EXISTS vod_cat ON vod (account, category, position);
CREATE INDEX IF NOT EXISTS vod_pos ON vod (account, position);
CREATE INDEX IF NOT EXISTS vod_added ON vod (account, added);
CREATE INDEX IF NOT EXISTS vod_rating ON vod (account, rating);
CREATE INDEX IF NOT EXISTS vod_year ON vod (account, year);
CREATE INDEX IF NOT EXISTS vod_norm ON vod (account, norm);
CREATE TABLE IF NOT EXISTS series (
  account TEXT, id TEXT, name TEXT, norm TEXT, logo TEXT, category TEXT, rating REAL, year INTEGER, plot TEXT,
  added INTEGER, position INTEGER, PRIMARY KEY (account, id));
CREATE INDEX IF NOT EXISTS series_cat ON series (account, category, position);
CREATE INDEX IF NOT EXISTS series_pos ON series (account, position);
CREATE INDEX IF NOT EXISTS series_added ON series (account, added);
CREATE INDEX IF NOT EXISTS series_rating ON series (account, rating);
CREATE INDEX IF NOT EXISTS series_year ON series (account, year);
CREATE INDEX IF NOT EXISTS series_norm ON series (account, norm);
CREATE TABLE IF NOT EXISTS series_info (account TEXT, id TEXT, data TEXT, fetched REAL, PRIMARY KEY (account, id));
CREATE TABLE IF NOT EXISTS epg (
  account TEXT, channel TEXT, start INTEGER, stop INTEGER, title TEXT, norm TEXT, descr TEXT, category TEXT,
  PRIMARY KEY (account, channel, start));
CREATE INDEX IF NOT EXISTS epg_time ON epg (account, start);
CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT, pin TEXT, kids INTEGER DEFAULT 0, color TEXT, created REAL);
CREATE TABLE IF NOT EXISTS favorites (
  profile TEXT, account TEXT, type TEXT, item TEXT, position INTEGER, added REAL, PRIMARY KEY (profile, account, type, item));
CREATE TABLE IF NOT EXISTS hidden (profile TEXT, account TEXT, type TEXT, item TEXT, PRIMARY KEY (profile, account, type, item));
CREATE TABLE IF NOT EXISTS history (
  profile TEXT, account TEXT, type TEXT, item TEXT, title TEXT, logo TEXT, position REAL DEFAULT 0, duration REAL DEFAULT 0,
  watched INTEGER DEFAULT 0, updated REAL, extra TEXT, PRIMARY KEY (profile, account, type, item));
CREATE INDEX IF NOT EXISTS hist_recent ON history (profile, updated);
CREATE TABLE IF NOT EXISTS tracks (profile TEXT, kind TEXT, lang TEXT, PRIMARY KEY (profile, kind));
CREATE TABLE IF NOT EXISTS recordings (
  id TEXT PRIMARY KEY, account TEXT, channel TEXT, channel_name TEXT, title TEXT, start REAL, stop REAL, source TEXT,
  status TEXT, file TEXT, size INTEGER, error TEXT, created REAL);
CREATE TABLE IF NOT EXISTS details (account TEXT, type TEXT, id TEXT, data TEXT, fetched REAL, PRIMARY KEY (account, type, id));
CREATE TABLE IF NOT EXISTS people (
  account TEXT, type TEXT, id TEXT, genre TEXT, actors TEXT, director TEXT, PRIMARY KEY (account, type, id));
CREATE TABLE IF NOT EXISTS tmdb (key TEXT PRIMARY KEY, data TEXT, fetched REAL);
CREATE TABLE IF NOT EXISTS variants (
  account TEXT, type TEXT, id TEXT, grp TEXT, quality TEXT, rank INTEGER, rep_all INTEGER, rep_cat INTEGER,
  pos_all INTEGER, pos_cat INTEGER, PRIMARY KEY (account, type, id));
CREATE INDEX IF NOT EXISTS variants_grp ON variants (account, type, grp);
CREATE INDEX IF NOT EXISTS variants_all ON variants (account, type, rep_all, pos_all);
-- toutes les versions d'une œuvre (langues, qualités) : versions.py
CREATE TABLE IF NOT EXISTS works (account TEXT, type TEXT, id TEXT, tmdb TEXT, tkey TEXT, lang TEXT, tags TEXT, year INTEGER,
  rank INTEGER, PRIMARY KEY (account, type, id));
CREATE INDEX IF NOT EXISTS works_tmdb ON works (account, type, tmdb);
CREATE INDEX IF NOT EXISTS works_tkey ON works (account, type, tkey);
CREATE TABLE IF NOT EXISTS wd_titles (key TEXT PRIMARY KEY, data TEXT, fetched REAL);
CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY, profile TEXT, account TEXT, channel TEXT, channel_name TEXT, title TEXT, start REAL, fired INTEGER DEFAULT 0);
"""


def norm(s: str | None) -> str:
    """Texte de recherche : minuscules, sans accents ni ponctuation superflue."""
    s = unicodedata.normalize("NFKD", (s or "").lower())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return " ".join(s.replace("|", " ").split())


def is_adult(name: str) -> bool:
    n = f" {norm(name)} "
    return any(w in n for w in ADULT_WORDS)


def hash_pin(pin: str, salt: bytes | None = None) -> str:
    salt = salt or os.urandom(16)
    h = hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, 120_000)
    return salt.hex() + ":" + h.hex()


def check_pin(pin: str, stored: str | None) -> bool:
    if not stored:
        return True
    salt, _, _h = stored.partition(":")
    return hash_pin(pin, bytes.fromhex(salt)) == stored


VAULT = b"vault"  # colonne ``secret`` : les secrets sont dans le Gestionnaire d'identifiants de Windows
MASK = "/…"


def vault_prefix() -> str:
    """Nom des secrets dans le Gestionnaire d'identifiants. Un dossier de données à part (tests, mode portable sur
    une clé) a ses propres secrets, pour ne jamais toucher à ceux de l'appli installée."""
    import hashlib
    import os
    if os.environ.get("SE7ENIPTVPLAYER_DATA_DIR"):
        return f"se7en IPTV Player ({hashlib.sha1(str(paths().data).encode()).hexdigest()[:8]}):"
    return "se7en IPTV Player:"


def is_remote(url: str) -> bool:
    return url.lower().startswith(("http://", "https://"))


def mask_url(url: str) -> str:
    """Adresse d'une liste M3U sans son chemin ni ses paramètres (ils contiennent les identifiants)."""
    if not is_remote(url):
        return url  # fichier local : rien de secret
    from urllib.parse import urlsplit
    p = urlsplit(url)
    return f"{p.scheme}://{p.hostname or ''}{MASK}"


class Store:
    def __init__(self, path: Path | None = None) -> None:
        self.path = path or (paths().data / "stream.db")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._local = threading.local()
        self._gen = 0  # changé par refresh() : chaque fil rouvre sa connexion (plans de requêtes recalculés)
        self.write_lock = threading.RLock()
        c = self.conn()
        with self.write_lock:
            c.executescript(DDL)
            c.execute("PRAGMA optimize=0x10002")  # statistiques des index à jour (rapide : seulement si utile)
            c.execute("INSERT OR REPLACE INTO meta VALUES ('schema', ?)", (str(SCHEMA),))
            if not c.execute("SELECT 1 FROM profiles LIMIT 1").fetchone():
                c.execute("INSERT INTO profiles VALUES (?, ?, NULL, 0, ?, ?)", ("main", "Moi", "#F1B9B2", time.time()))
            c.commit()
        self.migrate_secrets()

    def conn(self) -> sqlite3.Connection:
        c = getattr(self._local, "c", None)
        if c is not None and getattr(self._local, "gen", 0) != self._gen:
            try:
                c.close()
            except sqlite3.Error:
                pass
            c = None
        if c is None:
            c = sqlite3.connect(self.path, timeout=30, check_same_thread=False)
            c.row_factory = sqlite3.Row
            c.execute("PRAGMA journal_mode=WAL")
            c.execute("PRAGMA synchronous=NORMAL")
            c.execute("PRAGMA temp_store=MEMORY")
            c.execute("PRAGMA cache_size=-32000")
            self._local.c = c
            self._local.gen = self._gen
        return c

    def refresh(self) -> None:
        """Après une mise à jour du catalogue (des dizaines de milliers de lignes) : statistiques des index refaites et
        connexions rouvertes. Sans ça, les connexions ouvertes avant gardaient des plans faits pour un petit catalogue :
        une page de films passait de 4 ms à 300 ms jusqu'au redémarrage de l'appli."""
        with self.write_lock:
            c = self.conn()
            c.execute("PRAGMA analysis_limit=2000")
            c.execute("ANALYZE")
            c.commit()
            self._gen += 1

    def q(self, sql: str, params: Iterable | dict = ()) -> list[dict]:
        return [dict(r) for r in self.conn().execute(sql, params).fetchall()]

    def one(self, sql: str, params: Iterable | dict = ()) -> dict | None:
        r = self.conn().execute(sql, params).fetchone()
        return dict(r) if r else None

    def run(self, sql: str, params: Iterable | dict = ()) -> int:
        with self.write_lock:
            c = self.conn()
            cur = c.execute(sql, params)
            c.commit()
            return cur.rowcount

    def many(self, sql: str, rows: Iterable[tuple]) -> None:
        with self.write_lock:
            c = self.conn()
            c.executemany(sql, rows)
            c.commit()

    # ---------------------------------------------------------------- comptes
    @staticmethod
    def _clean_info(info: dict | None) -> str:
        """Le serveur renvoie le nom d'utilisateur et le mot de passe dans user_info : on ne les garde jamais en clair."""
        info = dict(info or {})
        if isinstance(info.get("user_info"), dict):
            info["user_info"] = {k: v for k, v in info["user_info"].items() if k not in ("username", "password")}
        return json.dumps(info)

    # Les secrets d'un abonnement (mot de passe Xtream, adresse M3U complète) sont dans le Gestionnaire d'identifiants
    # de Windows. La base ne garde qu'un repère (``secret`` = VAULT) et une adresse M3U masquée, pour l'affichage.
    def _vault_target(self, aid: str) -> str:
        return f"{vault_prefix()}{aid}"

    def _secrets(self, aid: str, legacy: bytes | None) -> dict:
        if legacy and bytes(legacy) != VAULT:  # ancien format (chiffré DPAPI dans la base), pas encore migré
            try:
                return {"password": security.unprotect(bytes(legacy)).decode()}
            except OSError:
                return {}
        raw = security.vault_read(self._vault_target(aid))
        try:
            return json.loads(raw.decode()) if raw else {}
        except (ValueError, UnicodeDecodeError):
            return {}

    def _store_secrets(self, aid: str, name: str, username: str, secrets: dict) -> bytes | None:
        """Range les secrets dans le Gestionnaire d'identifiants. Renvoie la valeur de la colonne ``secret``."""
        secrets = {k: v for k, v in secrets.items() if v}
        if not secrets:
            security.vault_delete(self._vault_target(aid))
            return None
        try:
            security.vault_write(self._vault_target(aid), json.dumps(secrets).encode(), username=username or name,
                                 comment=f"se7en IPTV Player : {name}")
        except OSError as e:
            raise MediaLabError("vault_failed", "Windows a refusé d'enregistrer les identifiants.",
                                "Ouvre le « Gestionnaire d'identifiants » de Windows pour vérifier qu'il fonctionne, "
                                "puis réessaie.", detail=str(e)) from e
        return VAULT

    def add_account(self, kind: str, name: str, *, server: str = "", username: str = "", password: str = "",
                    m3u_url: str = "", epg_url: str = "", output: str = "ts", user_agent: str = "",
                    info: dict | None = None) -> dict:
        aid = uuid.uuid4().hex[:10]
        pos = (self.one("SELECT MAX(position) AS p FROM accounts") or {}).get("p") or 0
        remote = m3u_url if is_remote(m3u_url) else ""
        secret = self._store_secrets(aid, name, username, {"password": password, "m3u_url": remote})
        self.run("INSERT INTO accounts (id, kind, name, server, username, secret, m3u_url, epg_url, output, user_agent, info,"
                 " position, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                 (aid, kind, name, server, username, secret, mask_url(m3u_url), epg_url, output, user_agent,
                  self._clean_info(info), pos + 1, time.time()))
        return self.account(aid)

    def update_account(self, aid: str, **values: Any) -> dict:
        pw, url = values.pop("password", None), values.pop("m3u_url", None)
        if url is not None and MASK in url:  # l'adresse masquée renvoyée telle quelle par le formulaire : inchangée
            url = None
        if pw is not None or url is not None:
            r = self.one("SELECT name, username, secret FROM accounts WHERE id=?", (aid,)) or {}
            secrets = self._secrets(aid, r.get("secret"))
            if pw is not None:
                secrets["password"] = pw
            if url is not None:
                secrets["m3u_url"] = url if is_remote(url) else ""
                values["m3u_url"] = mask_url(url)
            values["secret"] = self._store_secrets(aid, values.get("name") or r.get("name") or "",
                                                   values.get("username") or r.get("username") or "", secrets)
        if "info" in values and not isinstance(values["info"], str):
            values["info"] = self._clean_info(values["info"])
        if "counts" in values and not isinstance(values["counts"], str):
            values["counts"] = json.dumps(values["counts"])
        allowed = {"name", "server", "username", "secret", "m3u_url", "epg_url", "output", "user_agent", "info", "synced",
                   "epg_synced", "counts", "position"}
        sets = {k: v for k, v in values.items() if k in allowed}
        if sets:
            self.run(f"UPDATE accounts SET {', '.join(f'{k}=?' for k in sets)} WHERE id=?", (*sets.values(), aid))
        return self.account(aid)

    def account(self, aid: str, with_secret: bool = False) -> dict:
        r = self.one("SELECT * FROM accounts WHERE id=?", (aid,))
        if not r:
            raise MediaLabError("account_not_found", "Cet abonnement n'existe plus.")
        return self._account_out(r, with_secret)

    def accounts(self) -> list[dict]:
        return [self._account_out(r, False) for r in self.q("SELECT * FROM accounts ORDER BY position, created")]

    def _account_out(self, r: dict, with_secret: bool) -> dict:
        secret = r.pop("secret", None)
        r["info"] = json.loads(r.get("info") or "{}")
        r["counts"] = json.loads(r.get("counts") or "{}")
        r["has_password"] = bool(secret) and r.get("kind") != "m3u"
        if with_secret:
            secrets = self._secrets(r["id"], secret) if secret else {}
            r["password"] = secrets.get("password") or ""
            if secrets.get("m3u_url"):
                r["m3u_url"] = secrets["m3u_url"]
        return r

    def migrate_secrets(self) -> int:
        """Anciennes versions : mot de passe chiffré (DPAPI) et adresse M3U en clair dans la base. On les déplace
        dans le Gestionnaire d'identifiants. Sans effet une fois fait ; un échec laisse le compte tel quel."""
        moved = 0
        for r in self.q("SELECT id, name, username, secret, m3u_url FROM accounts"):
            legacy = r["secret"] is not None and bytes(r["secret"]) != VAULT
            plain_url = is_remote(r["m3u_url"] or "") and MASK not in r["m3u_url"]
            if not legacy and not plain_url:
                continue
            try:
                secrets = self._secrets(r["id"], r["secret"])
                if legacy and not secrets:
                    continue  # illisible (base copiée d'un autre PC) : on ne détruit rien
                if plain_url:
                    secrets["m3u_url"] = r["m3u_url"]
                marker = self._store_secrets(r["id"], r["name"], r["username"] or "", secrets)
                self.run("UPDATE accounts SET secret=?, m3u_url=? WHERE id=?", (marker, mask_url(r["m3u_url"] or ""), r["id"]))
                moved += 1
            except (OSError, MediaLabError):
                continue
        if moved:
            with self.write_lock:
                self.conn().execute("VACUUM")  # les anciennes valeurs ne restent pas dans les pages libres du fichier
        return moved

    def delete_account(self, aid: str) -> None:
        with self.write_lock:
            c = self.conn()
            for t in ("categories", "channels", "vod", "series", "series_info", "epg"):
                c.execute(f"DELETE FROM {t} WHERE account=?", (aid,))
            for t in ("favorites", "hidden", "history", "reminders"):
                c.execute(f"DELETE FROM {t} WHERE account=?", (aid,))
            c.execute("DELETE FROM accounts WHERE id=?", (aid,))
            c.commit()
        security.vault_delete(self._vault_target(aid))

    # ---------------------------------------------------------------- profils
    def profiles(self) -> list[dict]:
        out = self.q("SELECT id, name, kids, color, pin IS NOT NULL AS locked, created FROM profiles ORDER BY created")
        for p in out:
            p["locked"] = bool(p["locked"])
            p["kids"] = bool(p["kids"])
        return out

    def add_profile(self, name: str, kids: bool = False, color: str = "#7FA7AC") -> dict:
        pid = uuid.uuid4().hex[:8]
        self.run("INSERT INTO profiles VALUES (?, ?, NULL, ?, ?, ?)", (pid, name.strip()[:40] or "Profil", int(kids), color, time.time()))
        return next(p for p in self.profiles() if p["id"] == pid)

    def update_profile(self, pid: str, name: str | None = None, kids: bool | None = None, color: str | None = None) -> None:
        if name is not None:
            self.run("UPDATE profiles SET name=? WHERE id=?", (name.strip()[:40] or "Profil", pid))
        if kids is not None:
            self.run("UPDATE profiles SET kids=? WHERE id=?", (int(kids), pid))
        if color is not None:
            self.run("UPDATE profiles SET color=? WHERE id=?", (color, pid))

    def set_pin(self, pid: str, pin: str | None) -> None:
        self.run("UPDATE profiles SET pin=? WHERE id=?", (hash_pin(pin) if pin else None, pid))

    def profile_pin(self, pid: str) -> str | None:
        r = self.one("SELECT pin FROM profiles WHERE id=?", (pid,))
        return r["pin"] if r else None

    def delete_profile(self, pid: str) -> None:
        if pid == "main":
            raise MediaLabError("profile_main", "Le profil principal ne peut pas être supprimé.")
        with self.write_lock:
            c = self.conn()
            for t in ("favorites", "hidden", "history", "tracks", "reminders"):
                c.execute(f"DELETE FROM {t} WHERE profile=?", (pid,))
            c.execute("DELETE FROM profiles WHERE id=?", (pid,))
            c.commit()

    # ---------------------------------------------------------------- réglages (clé / valeur)
    def get_meta(self, k: str, default: Any = None) -> Any:
        r = self.one("SELECT v FROM meta WHERE k=?", (k,))
        return json.loads(r["v"]) if r else default

    def set_meta(self, k: str, v: Any) -> None:
        self.run("INSERT OR REPLACE INTO meta VALUES (?, ?)", (k, json.dumps(v)))
