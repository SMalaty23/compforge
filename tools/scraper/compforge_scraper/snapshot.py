"""Snapshots of world.db: what it held after every reading that changed it (CLAUDE.md section 9).

A snapshot is a copy of world.db in a file of its own, in the folder `snapshots` next to it. It
holds the real world as it was read and nothing of the game: what was decided about a club (is
it in the game, which team is it) is not a fact about the world, and is left out of the copy.

A snapshot is kept when a `load` or a `crawl` has changed what the database says about the
world, and never for a reading that changed nothing. The first time, the database as it was
before the reading is kept too, so that there is something to compare with. world.db itself
remembers which snapshot it is equal to (its `meta` table).

The app compares two snapshots to list what changed in the real world, and a project says
which snapshot it was built from. Snapshots are only ever added here: nothing in this module
deletes one. They are files under data/, so they can be thrown away by hand; world.db can
still be built again from the bundles, and the next reading starts a new line of snapshots.
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import urllib.parse
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

#: The folder next to world.db that holds them.
FOLDER = "snapshots"

#: The tables that say something about the real world, and the columns of each that do not:
#: `fc_nation_id` is found out on the game's side, and `retrieved` is the day of a reading, which
#: changes when the same thing is read again.
REAL_WORLD: tuple[tuple[str, frozenset[str]], ...] = (
    ("countries", frozenset({"fc_nation_id"})),
    ("competitions", frozenset()),
    ("seasons", frozenset()),
    ("clubs", frozenset()),
    ("squad_players", frozenset()),
    ("club_competition", frozenset()),
    ("formats", frozenset()),
    ("standings", frozenset()),
    ("season_state", frozenset({"retrieved"})),
)
#: Tables added later, and counted only once they hold something, so that the fingerprint of a reading
#: made before them is what it was. `approved` is what Samer decided and `fetched` the day of a reading.
LATER_REAL_WORLD: tuple[tuple[str, frozenset[str]], ...] = (
    ("club_assets", frozenset({"approved", "fetched"})),
    ("national_teams", frozenset()),
    ("national_squads", frozenset()),
    ("national_assets", frozenset({"approved", "fetched"})),
)
#: What the game's side decided: not part of a snapshot.
GAME_SIDE = ("fc_team_candidates", "fc_team_map")
#: Columns of the real world's tables that hold a decision, and what a snapshot has in them instead.
GAME_SIDE_COLUMNS = (("club_assets", "approved", 0), ("national_assets", "approved", 0))

#: The `what` of a snapshot that was kept because a reading was about to change a database no snapshot was equal to.
AS_IT_WAS = "the database as it was before a reading"
_TAKEN = "%Y-%m-%dT%H:%M:%SZ"

_ID = re.compile(r"^\d{8}T\d{6}Z-[0-9a-f]{8}$")


@dataclass(frozen=True)
class Snapshot:
    #: "20261207T101500Z-1a2b3c4d": when it was taken (UTC) and the start of its digest.
    id: str
    #: "2026-12-07T10:15:00Z"
    taken: str
    #: SHA-256 of what the real-world tables held.
    digest: str
    #: What was done: "crawl EG", "load two-tiers.json", or that it is the database as it was before a reading.
    what: str
    file: Path


def digest(conn: sqlite3.Connection) -> str:
    """A fingerprint of what the database says about the real world.

    Two databases with the same fingerprint say the same. A value that is not there (NULL) is
    left out, so a column that is added later and still empty does not change the fingerprint
    of an older reading.
    """
    sha = hashlib.sha256()
    later = [(table, skipped) for table, skipped in LATER_REAL_WORLD if _holds_rows(conn, table)]
    for table, skipped in (*REAL_WORLD, *later):
        columns = [row[1] for row in conn.execute(f"PRAGMA table_info({table})") if row[1] not in skipped]
        rows = []
        for row in conn.execute(f"SELECT {', '.join(columns)} FROM {table}"):
            rows.append(json.dumps({c: v for c, v in zip(columns, row) if v is not None}, sort_keys=True, ensure_ascii=False, separators=(",", ":")))
        sha.update(f"{table}:{len(rows)}\n".encode("utf-8"))
        for line in sorted(rows):
            sha.update(line.encode("utf-8") + b"\n")
    return sha.hexdigest()


def _holds_rows(conn: sqlite3.Connection, table: str) -> bool:
    try:
        return conn.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone() is not None
    except sqlite3.OperationalError:  # a file older than the table
        return False


def is_empty(conn: sqlite3.Connection) -> bool:
    """Whether the database says nothing about the world yet."""
    return all(conn.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone() is None for table, _skipped in REAL_WORLD)


def folder_of(db_path: str | Path) -> Path:
    return Path(db_path).parent / FOLDER


def _meta(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return None if row is None else row[0]


def _set_meta(conn: sqlite3.Connection, values: dict[str, str]) -> None:
    conn.executemany("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", list(values.items()))


def _read(file: Path) -> Snapshot | None:
    """What a snapshot file says about itself, or None when it is not one."""
    if not _ID.match(file.stem):
        return None
    try:
        conn = sqlite3.connect(f"file:{urllib.parse.quote(file.as_posix(), safe='/:')}?mode=ro", uri=True)
    except sqlite3.Error:
        return None
    try:
        said = dict(conn.execute("SELECT key, value FROM meta WHERE key LIKE 'snapshot%'").fetchall())
    except sqlite3.Error:
        return None
    finally:
        conn.close()
    if said.get("snapshot") != file.stem or "snapshot.digest" not in said:
        return None
    return Snapshot(id=file.stem, taken=said.get("snapshot.taken", ""), digest=said["snapshot.digest"], what=said.get("snapshot.what", ""), file=file)


def listing(db_path: str | Path) -> list[Snapshot]:
    """The snapshots next to a database, the oldest first."""
    folder = folder_of(db_path)
    if not folder.is_dir():
        return []
    found = [_read(file) for file in sorted(folder.glob("*.db"))]
    return [snapshot for snapshot in found if snapshot is not None]


def current(conn: sqlite3.Connection, db_path: str | Path) -> Snapshot | None:
    """The snapshot the database is equal to now, when there is one."""
    named = _meta(conn, "snapshot")
    if named is None or _meta(conn, "snapshot.digest") != digest(conn):
        return None
    return _read(folder_of(db_path) / f"{named}.db")


def forget(conn: sqlite3.Connection) -> None:
    """Say that the database is equal to no snapshot, because a reading is about to change it.

    `keep` says which one it is equal to once the reading is done. A reading that is cut off in
    between (the process is killed) then leaves a database that names no snapshot, and not one
    that names a snapshot it no longer agrees with: the app takes the name at its word.
    """
    conn.execute("DELETE FROM meta WHERE key IN ('snapshot', 'snapshot.digest')")
    conn.commit()


def keep(conn: sqlite3.Connection, db_path: str | Path, what: str, now: datetime | None = None) -> Snapshot | None:
    """Keep a snapshot of the database as it is, unless it says nothing yet or a snapshot of exactly this
    is there already. Returns the snapshot that was made, or None when none was.

    When an older snapshot holds exactly this (the database was built again from its bundles, or a
    reading took the world back to where it was), the database is pointed at that one and no file is made.
    """
    if str(db_path) == ":memory:" or is_empty(conn):
        return None
    conn.commit()
    now_digest = digest(conn)
    folder = folder_of(db_path)
    same = [snapshot for snapshot in listing(db_path) if snapshot.digest == now_digest]
    if same:
        if _meta(conn, "snapshot") not in {snapshot.id for snapshot in same}:
            _set_meta(conn, {"snapshot": same[-1].id, "snapshot.digest": now_digest})
            conn.commit()
        return None

    moment = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(microsecond=0)
    # The names sort in the order the snapshots were taken, also when two are taken within a second.
    for older in listing(db_path)[-1:]:
        try:
            last = datetime.strptime(older.taken, _TAKEN).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        if moment <= last:
            moment = last + timedelta(seconds=1)
    name = f"{moment:%Y%m%dT%H%M%SZ}-{now_digest[:8]}"
    folder.mkdir(parents=True, exist_ok=True)
    file = folder / f"{name}.db"
    part = folder / f"{name}.part"
    part.unlink(missing_ok=True)
    copy = sqlite3.connect(str(part))
    try:
        conn.backup(copy)
        for table in GAME_SIDE:
            copy.execute(f"DELETE FROM {table}")
        for table, column, value in GAME_SIDE_COLUMNS:
            copy.execute(f"UPDATE {table} SET {column} = ?", (value,))
        _set_meta(copy, {"snapshot": name, "snapshot.taken": moment.strftime(_TAKEN), "snapshot.digest": now_digest, "snapshot.what": what})
        copy.commit()
        copy.execute("VACUUM")
    finally:
        copy.close()
    # Under its own name only when it is whole: a file that is there is a snapshot.
    part.replace(file)
    _set_meta(conn, {"snapshot": name, "snapshot.digest": now_digest})
    conn.commit()
    return Snapshot(id=name, taken=moment.strftime(_TAKEN), digest=now_digest, what=what, file=file)
