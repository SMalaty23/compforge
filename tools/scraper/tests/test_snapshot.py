"""Snapshots: what world.db held after every reading that changed it. No network."""

from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from compforge_scraper import SCHEMA_VERSION, cli, db, snapshot
from compforge_scraper.bundle import load_bundle, parse_bundle
from compforge_scraper.cli import main

from . import sample

NOON = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)


def renamed() -> dict:
    """The sample bundle with one thing in the world changed: a club has another name."""
    data = sample.bundle()
    data["clubs"][0]["name"] = "Harbour Town"
    return data


class SnapshotTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = self.dir / "data" / "world.db"
        self.folder = self.dir / "data" / "snapshots"

    def open(self) -> sqlite3.Connection:
        conn = db.connect(self.db)
        self.addCleanup(conn.close)
        return conn

    def loaded(self, data: dict | None = None) -> sqlite3.Connection:
        conn = self.open()
        load_bundle(conn, parse_bundle(data or sample.bundle()))
        return conn

    def files(self) -> list[str]:
        return sorted(file.name for file in self.folder.iterdir()) if self.folder.is_dir() else []

    def cli(self, *args: str, now: datetime = NOON) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(self.db), *args], network={"now": lambda: now})
        return code, out.getvalue(), err.getvalue()

    def bundle_file(self, data: dict, name: str = "testland.json") -> Path:
        path = self.dir / name
        path.write_text(json.dumps(data), encoding="utf-8")
        return path

    # -- the fingerprint ---------------------------------------------------------------

    def test_the_same_world_has_the_same_fingerprint(self) -> None:
        one = self.loaded()
        other = db.connect(":memory:")
        self.addCleanup(other.close)
        load_bundle(other, parse_bundle(sample.bundle()))
        self.assertEqual(snapshot.digest(one), snapshot.digest(other))
        load_bundle(other, parse_bundle(renamed()))
        self.assertNotEqual(snapshot.digest(one), snapshot.digest(other))

    def test_what_is_not_the_world_does_not_change_the_fingerprint(self) -> None:
        conn = self.loaded()
        before = snapshot.digest(conn)
        # What the game side decided about a club, and which nation a country is in the game.
        conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status) VALUES ('manual:harbour', 7, 'confirmed')")
        conn.execute("INSERT INTO fc_team_candidates (club_id, rank, fc_team_id, score) VALUES ('manual:mill', 1, 9, 0.5)")
        conn.execute("UPDATE countries SET fc_nation_id = 111")
        # The same thing read again on another day.
        conn.execute("UPDATE season_state SET retrieved = '2027-01-01'")
        conn.execute("INSERT INTO meta (key, value) VALUES ('anything', 'at all')")
        self.assertEqual(snapshot.digest(conn), before)
        # A column that is added later and says nothing yet.
        conn.execute("ALTER TABLE clubs ADD COLUMN nickname TEXT")
        self.assertEqual(snapshot.digest(conn), before)
        conn.execute("UPDATE clubs SET nickname = 'The Gulls' WHERE club_id = 'manual:harbour'")
        self.assertNotEqual(snapshot.digest(conn), before)

    def test_every_fact_about_the_world_is_in_the_fingerprint(self) -> None:
        conn = self.loaded()
        changes = [
            "UPDATE clubs SET sponsor = 'Bay Ferries' WHERE club_id = 'manual:harbour'",
            "UPDATE clubs SET color1 = '#000000' WHERE club_id = 'manual:harbour'",
            "UPDATE standings SET points = 99 WHERE position = 1",
            "UPDATE season_state SET finished = 1 WHERE season_id = 2026",
            "DELETE FROM club_competition WHERE club_id = 'manual:north' AND competition_id = 'manual:ZZC'",
            "UPDATE competitions SET tier = 2 WHERE competition_id = 'manual:ZZ1'",
            "UPDATE formats SET format = '{}' WHERE competition_id = 'manual:ZZC'",
            "INSERT INTO squad_players (club_id, listed, name) VALUES ('manual:harbour', 1, 'Adam Keeper')",
            "UPDATE countries SET name = 'Testlandia'",
            "UPDATE seasons SET label = '2026-27' WHERE season_id = 2026",
        ]
        seen = {snapshot.digest(conn)}
        for change in changes:
            conn.execute(change)
            seen.add(snapshot.digest(conn))
        self.assertEqual(len(seen), len(changes) + 1)

    # -- keeping -----------------------------------------------------------------------

    def test_a_reading_from_before_the_crests_keeps_its_fingerprint(self) -> None:
        # Samer's own world.db was read before crests were: the table that came with them changes nothing until it holds a crest.
        conn = self.loaded()
        with_table = snapshot.digest(conn)
        conn.execute("DROP TABLE club_assets")
        self.assertEqual(snapshot.digest(conn), with_table)
        conn.close()
        conn = self.open()  # the table is made again
        conn.execute("INSERT INTO club_assets (club_id, crest_png, sha256, fetched) VALUES ('manual:harbour', 'crests/x.png', 'ab', '2026-12-08T10:00:00Z')")
        crest = snapshot.digest(conn)
        self.assertNotEqual(crest, with_table)
        # Samer's word on it and the day it was read are not facts about the world; the picture is.
        conn.execute("UPDATE club_assets SET approved = 1, fetched = '2026-12-09T10:00:00Z'")
        self.assertEqual(snapshot.digest(conn), crest)
        conn.execute("UPDATE club_assets SET sha256 = 'cd'")
        self.assertNotEqual(snapshot.digest(conn), crest)

    def test_an_empty_database_is_not_kept(self) -> None:
        conn = self.open()
        self.assertTrue(snapshot.is_empty(conn))
        self.assertIsNone(snapshot.keep(conn, self.db, "nothing", NOON))
        self.assertEqual(self.files(), [])
        self.assertEqual(snapshot.listing(self.db), [])
        self.assertIsNone(snapshot.current(conn, self.db))

    def test_a_snapshot_is_a_copy_of_the_world_and_of_nothing_else(self) -> None:
        conn = self.loaded()
        conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status) VALUES ('manual:harbour', 7, 'confirmed')")
        conn.execute("INSERT INTO fc_team_candidates (club_id, rank, fc_team_id, score) VALUES ('manual:mill', 1, 9, 0.5)")
        made = snapshot.keep(conn, self.db, "load testland.json", NOON)
        self.assertIsNotNone(made)
        self.assertEqual(made.id, f"20261207T120000Z-{snapshot.digest(conn)[:8]}")
        self.assertEqual((made.taken, made.what, made.digest), ("2026-12-07T12:00:00Z", "load testland.json", snapshot.digest(conn)))
        self.assertEqual(self.files(), [f"{made.id}.db"])
        self.assertEqual(made.file, self.folder / f"{made.id}.db")

        copy = sqlite3.connect(made.file)
        self.addCleanup(copy.close)
        self.assertEqual(copy.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
        for table, _skipped in snapshot.REAL_WORLD:
            self.assertEqual(copy.execute(f"SELECT * FROM {table} ORDER BY 1, 2").fetchall(), [tuple(r) for r in conn.execute(f"SELECT * FROM {table} ORDER BY 1, 2")], table)
        self.assertEqual(snapshot.digest(copy), made.digest)
        # What was decided about a club is not a fact about the world: the copy has none of it, the database all of it.
        self.assertEqual([copy.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in snapshot.GAME_SIDE], [0, 0])
        self.assertEqual([conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in snapshot.GAME_SIDE], [1, 1])
        # The database knows which snapshot it is equal to, and stops being equal the moment the world in it changes.
        self.assertEqual(snapshot.current(conn, self.db), made)
        self.assertEqual(snapshot.listing(self.db), [made])
        conn.execute("UPDATE clubs SET name = 'Harbour Town' WHERE club_id = 'manual:harbour'")
        self.assertIsNone(snapshot.current(conn, self.db))

    def test_nothing_new_makes_no_new_snapshot(self) -> None:
        conn = self.loaded()
        first = snapshot.keep(conn, self.db, "first", NOON)
        self.assertIsNone(snapshot.keep(conn, self.db, "again", NOON))
        # A decision on the game's side is not news about the world.
        conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status) VALUES ('manual:harbour', 7, 'confirmed')")
        self.assertIsNone(snapshot.keep(conn, self.db, "again", NOON))
        self.assertEqual(self.files(), [f"{first.id}.db"])

    def test_snapshots_sort_in_the_order_they_were_taken(self) -> None:
        conn = self.loaded()
        first = snapshot.keep(conn, self.db, "first", NOON)
        # Within the same second, and even with a clock that went back: the next one still sorts after.
        load_bundle(conn, parse_bundle(renamed()))
        second = snapshot.keep(conn, self.db, "second", NOON)
        conn.execute("UPDATE clubs SET name = 'Harbour Village' WHERE club_id = 'manual:harbour'")
        third = snapshot.keep(conn, self.db, "third", datetime(2026, 12, 1, tzinfo=timezone.utc))
        self.assertEqual([s.taken for s in (first, second, third)], ["2026-12-07T12:00:00Z", "2026-12-07T12:00:01Z", "2026-12-07T12:00:02Z"])
        self.assertEqual(snapshot.listing(self.db), [first, second, third])
        self.assertEqual(self.files(), sorted(f"{s.id}.db" for s in (first, second, third)))
        self.assertEqual([s.what for s in snapshot.listing(self.db)], ["first", "second", "third"])

    def test_a_world_that_comes_back_points_at_the_snapshot_it_had(self) -> None:
        conn = self.loaded()
        first = snapshot.keep(conn, self.db, "first", NOON)
        load_bundle(conn, parse_bundle(renamed()))
        second = snapshot.keep(conn, self.db, "second", NOON)
        self.assertEqual(snapshot.current(conn, self.db), second)
        load_bundle(conn, parse_bundle(sample.bundle()))
        self.assertIsNone(snapshot.keep(conn, self.db, "back", NOON))
        self.assertEqual(snapshot.current(conn, self.db), first)
        self.assertEqual(len(self.files()), 2)

    def test_a_database_that_is_built_again_finds_its_snapshot(self) -> None:
        conn = self.loaded()
        first = snapshot.keep(conn, self.db, "first", NOON)
        conn.close()
        self.db.unlink()
        again = self.loaded()
        self.assertIsNone(snapshot.current(again, self.db))
        self.assertIsNone(snapshot.keep(again, self.db, "built again", NOON))
        self.assertEqual(snapshot.current(again, self.db), first)
        self.assertEqual(self.files(), [f"{first.id}.db"])

    def test_a_file_that_is_not_a_snapshot_is_not_listed(self) -> None:
        conn = self.loaded()
        first = snapshot.keep(conn, self.db, "first", NOON)
        (self.folder / "notes.db").write_text("not a database", encoding="utf-8")
        (self.folder / "20261208T120000Z-00000000.db").write_text("not a database either", encoding="utf-8")
        # A copy under another name says it is another snapshot than its name does.
        (self.folder / "20261209T120000Z-11111111.db").write_bytes(first.file.read_bytes())
        (self.folder / "20261210T120000Z-22222222.part").write_bytes(first.file.read_bytes())
        self.assertEqual(snapshot.listing(self.db), [first])

    # -- the command line ----------------------------------------------------------------

    def test_a_load_keeps_a_snapshot_when_it_changed_the_world(self) -> None:
        code, out, err = self.cli("load", str(self.bundle_file(sample.bundle())))
        self.assertEqual((code, err), (0, ""))
        (first,) = snapshot.listing(self.db)
        self.assertEqual((first.taken, first.what), ("2026-12-07T12:00:00Z", "load testland.json"))
        self.assertIn(f"Snapshot {first.id}: the database as it is now ({self.folder})", out)
        self.assertNotIn("as it was before", out)

        # The same bundle again: nothing changed, no snapshot.
        code, out, err = self.cli("load", str(self.bundle_file(sample.bundle())))
        self.assertEqual((code, err), (0, ""))
        self.assertIn(f"Nothing changed in what the database says about the world: it is as snapshot {first.id} has it.", out)
        self.assertEqual(snapshot.listing(self.db), [first])

        # Something changed: one more.
        code, out, err = self.cli("load", str(self.bundle_file(renamed(), "renamed.json")), now=datetime(2026, 12, 8, 9, 30, tzinfo=timezone.utc))
        self.assertEqual((code, err), (0, ""))
        first_again, second = snapshot.listing(self.db)
        self.assertEqual(first_again, first)
        self.assertEqual((second.taken, second.what), ("2026-12-08T09:30:00Z", "load renamed.json"))

        code, out, err = self.cli("snapshots")
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(
            out.splitlines(),
            [f"{first.id}  2026-12-07T12:00:00Z  load testland.json", f"{second.id}  2026-12-08T09:30:00Z  load renamed.json  <- the database is as this one has it"],
        )

    def test_a_database_no_snapshot_knows_is_kept_as_it_was_first(self) -> None:
        # A database from before there were snapshots: filled, and no snapshot next to it.
        self.loaded().close()
        self.assertEqual(self.files(), [])
        code, out, err = self.cli("load", str(self.bundle_file(renamed(), "renamed.json")))
        self.assertEqual((code, err), (0, ""))
        was, now = snapshot.listing(self.db)
        self.assertEqual((was.what, was.taken), (snapshot.AS_IT_WAS, "2026-12-07T12:00:00Z"))
        self.assertEqual((now.what, now.taken), ("load renamed.json", "2026-12-07T12:00:01Z"))
        self.assertIn(f"Kept the database as it was before this reading: snapshot {was.id}", out)
        self.assertIn(f"Snapshot {now.id}: the database as it is now", out)
        names = []
        for kept in (was, now):
            with contextlib.closing(sqlite3.connect(kept.file)) as copy:
                names.append(copy.execute("SELECT name FROM clubs WHERE club_id = 'manual:harbour'").fetchone()[0])
        self.assertEqual(names, ["Harbour City", "Harbour Town"])

    def test_a_load_that_fails_keeps_what_was_loaded_before_it_failed(self) -> None:
        good = self.bundle_file(sample.bundle(), "good.json")
        # The second file is right as a file and points at a club nobody has: it is found out while loading.
        broken = sample.bundle()
        broken["clubs"] = []
        broken["countries"] = []
        broken["competitions"] = [{"id": "ZZ9", "name": "Nowhere Cup", "kind": "cup", "seasons": [{"season": 2026, "label": "2026/27", "clubs": ["nobody"]}]}]
        code, out, err = self.cli("load", str(good), str(self.bundle_file(broken, "broken.json")))
        self.assertEqual(code, 2)
        self.assertIn("was not loaded", err + out)
        (kept,) = snapshot.listing(self.db)
        self.assertEqual(kept.what, "load good.json broken.json")

    def test_a_reading_that_is_on_is_equal_to_no_snapshot(self) -> None:
        conn = self.loaded()
        first = snapshot.keep(conn, self.db, "first", NOON)

        def named() -> list[tuple[str]]:
            return [tuple(row) for row in conn.execute("SELECT value FROM meta WHERE key = 'snapshot'")]

        self.assertEqual(named(), [(first.id,)])
        snapshot.forget(conn)
        self.assertEqual(named(), [])
        self.assertIsNone(snapshot.current(conn, self.db))
        # The reading is done and changed nothing: the database is the snapshot it was, and no file is made.
        self.assertIsNone(snapshot.keep(conn, self.db, "again", NOON))
        self.assertEqual(named(), [(first.id,)])
        self.assertEqual(snapshot.current(conn, self.db), first)
        self.assertEqual(self.files(), [f"{first.id}.db"])

    def test_a_load_that_is_cut_off_leaves_a_database_that_names_no_snapshot(self) -> None:
        self.assertEqual(self.cli("load", str(self.bundle_file(sample.bundle())))[0], 0)
        (first,) = snapshot.listing(self.db)
        # A process that is killed after it loaded never gets to say which snapshot the database is equal to.
        with mock.patch.object(cli._Snapshots, "after", lambda self: None):
            self.assertEqual(self.cli("load", str(self.bundle_file(renamed(), "renamed.json")))[0], 0)
        with contextlib.closing(sqlite3.connect(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT key FROM meta WHERE key LIKE 'snapshot%'").fetchall(), [])
        self.assertEqual(snapshot.listing(self.db), [first])

        # The next reading finds a database no snapshot is equal to, and keeps it as it is before it does anything.
        code, out, _err = self.cli("load", str(self.bundle_file(renamed(), "renamed.json")), now=datetime(2026, 12, 8, 9, 0, tzinfo=timezone.utc))
        self.assertEqual(code, 0)
        _first, kept = snapshot.listing(self.db)
        self.assertEqual(kept.what, snapshot.AS_IT_WAS)
        self.assertIn(f"Kept the database as it was before this reading: snapshot {kept.id}", out)
        self.assertIn(f"Nothing changed in what the database says about the world: it is as snapshot {kept.id} has it.", out)
        with contextlib.closing(sqlite3.connect(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT value FROM meta WHERE key = 'snapshot'").fetchall(), [(kept.id,)])

    def test_no_snapshots_yet(self) -> None:
        code, out, _err = self.cli("snapshots")
        self.assertEqual(code, 1)
        self.assertIn("is not there yet", out)
        self.open().close()
        code, out, _err = self.cli("snapshots")
        self.assertEqual(code, 0)
        self.assertIn("No snapshot is kept yet", out)


if __name__ == "__main__":
    unittest.main()
