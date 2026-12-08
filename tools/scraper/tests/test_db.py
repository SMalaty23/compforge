"""world.db itself: made on first open, opened again as it is, and the command line around it."""

from __future__ import annotations

import contextlib
import io
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from compforge_scraper import SCHEMA_VERSION, db
from compforge_scraper.cli import main

from . import sample


class WorldDbTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def run_cli(self, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(self.dir / "data" / "world.db"), *args])
        return code, out.getvalue(), err.getvalue()

    def run_cli_on(self, path: Path, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--db", str(path), *args])
        return code, out.getvalue(), err.getvalue()

    def bundle_file(self, data: dict, name: str = "testland.json") -> Path:
        path = self.dir / name
        path.write_text(json.dumps(data), encoding="utf-8")
        return path

    def test_a_new_database_has_every_table_and_its_version(self) -> None:
        path = self.dir / "deep" / "world.db"
        conn = db.connect(path)
        try:
            tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            self.assertLessEqual(set(db.TABLES), tables)
            self.assertLessEqual({"meta", "season_state", "fc_team_candidates"}, tables)
            self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(conn.execute("PRAGMA foreign_keys").fetchone()[0], 1)
        finally:
            conn.close()
        # Opening it again changes nothing and loses nothing.
        db.connect(path).close()

    def test_a_database_from_an_older_version_gets_what_it_lacks(self) -> None:
        # A file as version 1 made it: no table for squads.
        path = self.dir / "world.db"
        conn = db.connect(path)
        conn.execute("INSERT INTO countries (country_id, name, source) VALUES ('ZZ', 'Testland', 'manual')")
        conn.execute("DROP TABLE squad_players")
        conn.execute("PRAGMA user_version = 1")
        conn.commit()
        conn.close()
        conn = db.connect(path)
        self.addCleanup(conn.close)
        self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM squad_players").fetchone()[0], 0)
        # What was in it is still in it.
        self.assertEqual(conn.execute("SELECT name FROM countries").fetchone()[0], "Testland")

    def test_a_database_of_version_2_gets_the_kit_columns(self) -> None:
        # A file as version 2 made it: its clubs have no kit maker and no sponsor.
        path = self.dir / "world.db"
        conn = db.connect(path)
        conn.execute("INSERT INTO countries (country_id, name, source) VALUES ('ZZ', 'Testland', 'manual')")
        conn.execute("INSERT INTO clubs (club_id, country_id, name, source, source_id) VALUES ('manual:a', 'ZZ', 'A', 'manual', 'a')")
        conn.execute("ALTER TABLE clubs DROP COLUMN kit_maker")
        conn.execute("ALTER TABLE clubs DROP COLUMN sponsor")
        conn.execute("PRAGMA user_version = 2")
        conn.commit()
        conn.close()
        raw = sqlite3.connect(path)
        self.assertNotIn("sponsor", {row[1] for row in raw.execute("PRAGMA table_info(clubs)")})
        raw.close()

        conn = db.connect(path)
        self.addCleanup(conn.close)
        self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
        self.assertEqual(tuple(conn.execute("SELECT name, kit_maker, sponsor FROM clubs").fetchone()), ("A", None, None))
        # They are where a new file has them: the last two columns of the table.
        fresh = db.connect(":memory:")
        self.addCleanup(fresh.close)
        columns = [row[1] for row in conn.execute("PRAGMA table_info(clubs)")]
        self.assertEqual(columns, [row[1] for row in fresh.execute("PRAGMA table_info(clubs)")])
        self.assertEqual(columns[-2:], ["kit_maker", "sponsor"])
        # A bundle is loaded into it like into any other.
        code, _out, err = self.run_cli_on(path, "load", str(self.bundle_file(sample.bundle())))
        self.assertEqual((code, err), (0, ""))

    def test_a_database_of_version_3_gets_the_crest_table(self) -> None:
        # A file as version 3 made it: no club_assets. Samer's own world.db of 3 Dec 2026 is older still (version 2).
        path = self.dir / "world.db"
        conn = db.connect(path)
        conn.execute("INSERT INTO countries (country_id, name, source) VALUES ('ZZ', 'Testland', 'manual')")
        conn.execute("INSERT INTO clubs (club_id, country_id, name, source, source_id) VALUES ('manual:a', 'ZZ', 'A', 'manual', 'a')")
        conn.execute("DROP TABLE club_assets")
        conn.execute("PRAGMA user_version = 3")
        conn.commit()
        conn.close()
        conn = db.connect(path)
        self.addCleanup(conn.close)
        self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM club_assets").fetchone()[0], 0)
        self.assertEqual(conn.execute("SELECT name FROM clubs").fetchone()[0], "A")
        # A crest row belongs to a club of the file, and is approved or not.
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO club_assets (club_id) VALUES ('manual:nobody')")
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO club_assets (club_id, approved) VALUES ('manual:a', 2)")

    def test_a_database_from_a_newer_version_is_left_alone(self) -> None:
        path = self.dir / "world.db"
        db.connect(path).close()
        raw = sqlite3.connect(path)
        raw.execute(f"PRAGMA user_version = {SCHEMA_VERSION + 1}")
        raw.commit()
        raw.close()
        with self.assertRaises(db.WorldDbError) as caught:
            db.connect(path)
        self.assertIn("newer CompForge", str(caught.exception))

    def test_the_map_table_keeps_its_own_rules(self) -> None:
        conn = db.connect(":memory:")
        self.addCleanup(conn.close)
        conn.execute("INSERT INTO countries (country_id, name, source) VALUES ('ZZ', 'Testland', 'manual')")
        conn.execute("INSERT INTO clubs (club_id, country_id, name, source, source_id) VALUES ('manual:a', 'ZZ', 'A', 'manual', 'a')")
        # "Not in the game" has no team, and a match has one.
        for team, status in ((5, "none"), (5, "rejected"), (None, "auto"), (None, "confirmed"), (None, "review"), (5, "maybe")):
            with self.assertRaises(sqlite3.IntegrityError, msg=f"{team} {status}"):
                conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status) VALUES ('manual:a', ?, ?)", (team, status))
        conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status) VALUES ('manual:a', NULL, 'none')")
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status) VALUES ('manual:nobody', NULL, 'none')")

    def test_load_and_show(self) -> None:
        code, out, err = self.run_cli("show")
        self.assertEqual(code, 1)
        self.assertIn("is not there yet", out)

        code, out, err = self.run_cli("load", str(self.bundle_file(sample.bundle())))
        self.assertEqual((code, err), (0, ""))
        self.assertIn("testland.json: 1 country, 2 competitions with 3 seasons, 4 clubs (source: manual)", out)

        code, out, err = self.run_cli("show")
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(
            out.splitlines(),
            [
                "1 country, 2 competitions, 4 clubs, 0 of them looked up in the game",
                "Testland [ZZ]",
                "  Testland First Division (league, tier 1) [manual:ZZ1]: 2025/26: 4 clubs, table of 4; 2026/27: 3 clubs",
                "  Testland Cup (cup) [manual:ZZC]: 2026/27: 4 clubs",
            ],
        )

    def test_one_bad_file_loads_none_of_them(self) -> None:
        good = self.bundle_file(sample.bundle(), "good.json")
        broken = sample.bundle()
        broken["clubs"][0]["name"] = ""
        bad = self.bundle_file(broken, "bad.json")
        code, out, err = self.run_cli("load", str(good), str(bad))
        self.assertEqual(code, 2)
        self.assertIn('Nothing was loaded. clubs[0]: "name" is missing', err)
        conn = db.connect(self.dir / "data" / "world.db")
        self.addCleanup(conn.close)
        self.assertEqual(sum(db.counts(conn).values()), 0)

        code, out, err = self.run_cli("load", str(self.dir / "nowhere.json"))
        self.assertEqual(code, 2)
        self.assertIn("Nothing was loaded.", err)
        (self.dir / "broken.json").write_text("{not json", encoding="utf-8")
        code, out, err = self.run_cli("load", str(self.dir / "broken.json"))
        self.assertEqual(code, 2)
        self.assertIn("is not JSON", err)

    def test_names_outside_latin_1_print(self) -> None:
        data = sample.bundle()
        data["countries"][0]["name"] = "Testlanň"
        self.run_cli("load", str(self.bundle_file(data)))
        code, out, err = self.run_cli("show")
        self.assertEqual(code, 0)
        self.assertIn("Testlanň [ZZ]", out)


if __name__ == "__main__":
    unittest.main()
