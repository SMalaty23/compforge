"""Bundles: what is checked, what is written, and that loading is all or nothing."""

from __future__ import annotations

import json
import sqlite3
import unittest

from compforge_scraper import db
from compforge_scraper.bundle import BundleError, load_bundle, parse_bundle

from . import sample


def dump(conn: sqlite3.Connection) -> dict[str, list[tuple]]:
    """Every row of every table, in a fixed order: two databases are the same when their dumps are."""
    out: dict[str, list[tuple]] = {}
    for (name,) in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"):
        out[name] = sorted((tuple(row) for row in conn.execute(f"SELECT * FROM {name}")), key=repr)
    return out


class BundleTest(unittest.TestCase):
    def setUp(self) -> None:
        self.conn = db.connect(":memory:")
        self.addCleanup(self.conn.close)

    def load(self, data: dict) -> None:
        load_bundle(self.conn, parse_bundle(data))

    def refused(self, change, message: str) -> None:
        data = sample.bundle()
        change(data)
        with self.assertRaises(BundleError) as caught:
            self.load(data)
        self.assertIn(message, str(caught.exception))

    def test_a_bundle_fills_every_table(self) -> None:
        summary = load_bundle(self.conn, parse_bundle(sample.bundle()))
        self.assertEqual(summary.line(), "1 country, 2 competitions with 3 seasons, 4 clubs")
        self.assertEqual(summary.warnings, [])
        self.assertEqual(
            db.counts(self.conn),
            {"countries": 1, "competitions": 2, "seasons": 2, "clubs": 4, "club_competition": 11, "formats": 2, "standings": 4, "squad_players": 0, "club_assets": 0, "fc_team_map": 0,
             "national_teams": 0, "national_squads": 0},
        )
        club = self.conn.execute("SELECT * FROM clubs WHERE club_id = 'manual:harbour'").fetchone()
        self.assertEqual(
            (club["name"], club["official_name"], club["short_name"], club["city"], club["stadium"], club["stadium_capacity"], club["founded"]),
            ("Harbour City", "Harbour City Football Club", "HAR", "Port Vale Bay", "Quay Road", 21000, 1899),
        )
        self.assertEqual((club["color1"], club["color2"], club["color3"]), ("#0a3d91", "#ffffff", None))
        self.assertEqual((club["country_id"], club["source"], club["source_id"]), ("ZZ", "manual", "harbour"))

    def test_the_final_table_is_kept_place_by_place(self) -> None:
        self.load(sample.bundle())
        rows = self.conn.execute(
            "SELECT position, club_id, points, note FROM standings WHERE competition_id = 'manual:ZZ1' AND season_id = 2025 ORDER BY position"
        ).fetchall()
        self.assertEqual(
            [tuple(r) for r in rows],
            [(1, "manual:mill", 13, "Champions"), (2, "manual:harbour", 11, None), (3, "manual:river", 5, None), (4, "manual:north", 4, "Relegated")],
        )
        state = self.conn.execute("SELECT season_id, finished, retrieved FROM season_state WHERE competition_id = 'manual:ZZ1' ORDER BY season_id").fetchall()
        self.assertEqual([tuple(r) for r in state], [(2025, 1, "2026-12-03"), (2026, 0, "2026-12-03")])
        # A season with a table and no list of clubs takes its clubs from the table, in table order.
        listed = self.conn.execute(
            "SELECT club_id FROM club_competition WHERE competition_id = 'manual:ZZ1' AND season_id = 2025 ORDER BY listed"
        ).fetchall()
        self.assertEqual([r[0] for r in listed], ["manual:mill", "manual:harbour", "manual:river", "manual:north"])
        fmt = json.loads(self.conn.execute("SELECT format FROM formats WHERE competition_id = 'manual:ZZ1'").fetchone()[0])
        self.assertEqual(fmt, {"teams": 4, "games": 2, "relegation": 1, "champion": True})

    def test_loading_twice_is_loading_once(self) -> None:
        self.load(sample.bundle())
        once = dump(self.conn)
        self.load(sample.bundle())
        self.assertEqual(dump(self.conn), once)

    def test_a_season_is_replaced_whole(self) -> None:
        self.load(sample.bundle())
        data = sample.bundle()
        season = data["competitions"][0]["seasons"][0]
        season["table"] = season["table"][:3]
        season["format"] = None
        self.load(data)
        places = self.conn.execute("SELECT COUNT(*) FROM standings WHERE competition_id = 'manual:ZZ1' AND season_id = 2025").fetchone()[0]
        clubs = self.conn.execute("SELECT COUNT(*) FROM club_competition WHERE competition_id = 'manual:ZZ1' AND season_id = 2025").fetchone()[0]
        formats = self.conn.execute("SELECT COUNT(*) FROM formats WHERE competition_id = 'manual:ZZ1'").fetchone()[0]
        self.assertEqual((places, clubs, formats), (3, 3, 0))

    def squads(self) -> list[tuple]:
        rows = self.conn.execute("SELECT club_id, listed, name, number, position, nation, source_id FROM squad_players ORDER BY club_id, listed")
        return [tuple(r) for r in rows]

    def test_a_squad_is_kept_in_the_order_it_is_listed(self) -> None:
        data = sample.bundle()
        data["clubs"][0]["squad"] = [
            {"name": "Adam Keeper", "number": 1, "position": "GK", "nation": "TLD", "id": "title:Adam Keeper"},
            {"name": "  Ben	Stopper ", "number": 4, "position": "DF", "nation": "TLD"},
            # A list can say next to nothing about a player, and a source can number its players.
            {"name": "Eli Younger", "id": 77},
        ]
        summary = load_bundle(self.conn, parse_bundle(data))
        self.assertEqual(summary.line(), "1 country, 2 competitions with 3 seasons, 4 clubs with 3 players")
        self.assertEqual(
            self.squads(),
            [
                ("manual:harbour", 1, "Adam Keeper", 1, "GK", "TLD", "title:Adam Keeper"),
                ("manual:harbour", 2, "Ben Stopper", 4, "DF", "TLD", None),
                ("manual:harbour", 3, "Eli Younger", None, None, None, "77"),
            ],
        )

    def test_a_squad_is_replaced_whole_and_left_alone_when_nothing_is_said(self) -> None:
        data = sample.bundle()
        data["clubs"][0]["squad"] = [{"name": "Adam Keeper", "number": 1}, {"name": "Ben Stopper", "number": 4}, {"name": "Carl Middle", "number": 8}]
        data["clubs"][1]["squad"] = [{"name": "Mill Hand", "number": 9}]
        self.load(data)
        # A bundle that says nothing about squads changes none of them.
        self.load(sample.bundle())
        self.assertEqual(len(self.squads()), 4)
        # A new list takes the place of the old one: nobody of the old list is left behind.
        data["clubs"][0]["squad"] = [{"name": "Carl Middle", "number": 8}, {"name": "New Signing", "number": 20}]
        del data["clubs"][1]["squad"]
        self.load(data)
        self.assertEqual([row[1:4] for row in self.squads()], [(1, "Carl Middle", 8), (2, "New Signing", 20), (1, "Mill Hand", 9)])
        # An empty list says the club has no squad.
        data["clubs"][0]["squad"] = []
        self.load(data)
        self.assertEqual([row[2] for row in self.squads()], ["Mill Hand"])

    def kit(self, club: str = "harbour") -> tuple[str | None, str | None]:
        return tuple(self.conn.execute("SELECT kit_maker, sponsor FROM clubs WHERE club_id = ?", (f"manual:{club}",)).fetchone())

    def test_a_kit_maker_and_a_sponsor(self) -> None:
        data = sample.bundle()
        data["clubs"][0].update({"kitMaker": " Anchor  Sportswear ", "sponsor": "Bay Ferries"})
        # Empty text says there is nobody: Mill Town plays with nothing on its shirt.
        data["clubs"][1].update({"kitMaker": "Loomwear", "sponsor": ""})
        self.load(data)
        self.assertEqual(self.kit("harbour"), ("Anchor Sportswear", "Bay Ferries"))
        self.assertEqual(self.kit("mill"), ("Loomwear", ""))
        # A club the bundle says nothing about has neither.
        self.assertEqual(self.kit("north"), (None, None))

    def test_a_kit_maker_and_a_sponsor_are_left_alone_when_nothing_is_said(self) -> None:
        data = sample.bundle()
        data["clubs"][0].update({"kitMaker": "Anchor", "sponsor": "Bay Ferries"})
        self.load(data)
        # No word about them (the key left out, or null) changes nothing: a page that has dropped its table
        # has not said that the club lost its sponsor.
        self.load(sample.bundle())
        self.assertEqual(self.kit(), ("Anchor", "Bay Ferries"))
        data["clubs"][0].update({"kitMaker": None, "sponsor": None})
        self.load(data)
        self.assertEqual(self.kit(), ("Anchor", "Bay Ferries"))
        # One of them said, the other not.
        data["clubs"][0].update({"kitMaker": None, "sponsor": "Quay Bank"})
        self.load(data)
        self.assertEqual(self.kit(), ("Anchor", "Quay Bank"))
        # Said to be nobody.
        data["clubs"][0].update({"kitMaker": None, "sponsor": " "})
        self.load(data)
        self.assertEqual(self.kit(), ("Anchor", ""))

    def test_a_kit_maker_that_is_not_a_name_is_refused(self) -> None:
        self.refused(lambda d: d["clubs"][0].update({"kitMaker": 7}), 'clubs[0]: "kitMaker" must be text, got 7')
        self.refused(lambda d: d["clubs"][0].update({"sponsor": ["Bay Ferries"]}), 'clubs[0]: "sponsor" must be text')
        self.refused(lambda d: d["clubs"][0].update({"sponsor": "x" * 121}), 'clubs[0]: "sponsor" is a name of up to 120 characters, got 121')

    def test_a_mistake_anywhere_loads_nothing(self) -> None:
        data = sample.bundle()
        data["competitions"][1]["seasons"][0]["clubs"].append("nobody")
        with self.assertRaises(BundleError) as caught:
            self.load(data)
        self.assertIn("not in the bundle's clubs or the database: manual:nobody", str(caught.exception))
        self.assertEqual(sum(db.counts(self.conn).values()), 0)

    def test_a_later_bundle_can_point_at_what_is_already_there(self) -> None:
        self.load(sample.bundle())
        self.load(
            {
                "format": "compforge-world/1", "source": "manual",
                "competitions": [{"id": "ZZS", "country": "ZZ", "name": "Testland Super Cup", "kind": "supercup", "seasons": [{"season": 2026, "clubs": ["mill", "harbour"]}]}],
            }
        )
        self.assertEqual(db.counts(self.conn)["competitions"], 3)
        # Another source's clubs are not its own: ids never cross from one source to the next.
        with self.assertRaises(BundleError):
            self.load(
                {
                    "format": "compforge-world/1", "source": "other",
                    "competitions": [{"id": "X", "country": "ZZ", "name": "X", "kind": "cup", "seasons": [{"season": 2026, "clubs": ["mill"]}]}],
                }
            )

    def test_what_the_game_side_decided_survives_a_reload(self) -> None:
        self.load(sample.bundle())
        self.conn.execute("UPDATE countries SET fc_nation_id = 111 WHERE country_id = 'ZZ'")
        self.conn.execute("INSERT INTO fc_team_map (club_id, fc_team_id, status, score, why) VALUES ('manual:mill', 1, 'confirmed', NULL, NULL)")
        self.conn.commit()
        self.load(sample.bundle())
        self.assertEqual(self.conn.execute("SELECT fc_nation_id FROM countries").fetchone()[0], 111)
        self.assertEqual(tuple(self.conn.execute("SELECT fc_team_id, status FROM fc_team_map").fetchone()), (1, "confirmed"))

    def test_what_is_refused(self) -> None:
        self.refused(lambda d: d.update(format="compforge-world/9"), '"format" must be "compforge-world/1"')
        self.refused(lambda d: d.update(source="Trans Fer"), '"source" must be a short lower-case word')
        self.refused(lambda d: d.update(retrieved="3 Dec"), '"retrieved" must be a date')
        self.refused(lambda d: d["countries"][0].update(id="Egypt"), "countries[0]: \"id\" must be an ISO country code")
        self.refused(lambda d: d["clubs"][0].update(name="  "), 'clubs[0]: "name" is empty')
        self.refused(lambda d: d["clubs"][1].update(colors=["red"]), "clubs[1].colors[0]: must be a colour")
        self.refused(lambda d: d["clubs"][1].update(founded=19), 'clubs[1]: "founded" must be 1800 to 2100')
        self.refused(lambda d: d["clubs"][1].update(country="XX"), "country XX is not in the bundle or the database")
        self.refused(lambda d: d["clubs"].append(dict(d["clubs"][0])), "club harbour is in the bundle twice")
        self.refused(lambda d: d["competitions"][0].update(kind="division"), '"kind" must be one of league, cup')
        self.refused(lambda d: d["competitions"][0].update(tier=None), 'a league needs its "tier"')
        self.refused(lambda d: d["competitions"][0]["seasons"][0]["table"][1].update(position=1), "the places must run from 1 to 4")
        self.refused(lambda d: d["competitions"][0]["seasons"][0]["table"][1].update(club="mill"), "manual:mill is in this table twice")
        self.refused(lambda d: d["competitions"][0]["seasons"][0]["table"][0].update(points="13"), '"points" must be a whole number')
        self.refused(lambda d: d["competitions"][0]["seasons"][0].update(format={"relegation": -1}), '"relegation" must be 0 or more')
        self.refused(lambda d: d["competitions"][0]["seasons"][1].update(clubs=[]), 'a season needs its "clubs" or a "table"')
        self.refused(lambda d: d["competitions"][0]["seasons"][0].update(clubs=["mill", "harbour", "river"]), "in a table but not among the season's clubs: manual:north")
        self.refused(lambda d: d["competitions"][0]["seasons"].append({"season": 2026, "clubs": ["mill"]}), "season 2026 is listed twice")
        self.refused(lambda d: d["clubs"][0].update(squad={"name": "Adam Keeper"}), "clubs[0].squad: must be a list")
        self.refused(lambda d: d["clubs"][0].update(squad=[{"number": 1}]), 'clubs[0].squad[0]: "name" is missing')
        self.refused(lambda d: d["clubs"][0].update(squad=[{"name": "A"}, {"name": "B", "position": "ST"}]), 'clubs[0].squad[1]: "position" must be one of GK, DF, MF, FW')
        self.refused(lambda d: d["clubs"][0].update(squad=[{"name": "A", "number": 0}]), 'clubs[0].squad[0]: "number" must be 1 to 99')
        self.refused(lambda d: d["clubs"][0].update(squad=[{"name": "A", "number": "7"}]), 'clubs[0].squad[0]: "number" must be a whole number')
        self.refused(lambda d: d["clubs"][0].update(squad=[{"name": "A", "id": ["x"]}]), "clubs[0].squad[0]: \"id\" must be the player's id at the source")

    def test_what_only_looks_odd_is_loaded_and_said(self) -> None:
        data = sample.bundle()
        data["competitions"][0]["seasons"][0]["format"]["teams"] = 18
        summary = load_bundle(self.conn, parse_bundle(data))
        self.assertEqual(summary.warnings, ["Testland First Division 2025/26: the format says 18 teams, and 4 clubs are listed"])

    def test_names_are_one_line(self) -> None:
        data = sample.bundle()
        data["clubs"][0]["name"] = "  Harbour\tCity\n"
        self.load(data)
        self.assertEqual(self.conn.execute("SELECT name FROM clubs WHERE club_id = 'manual:harbour'").fetchone()[0], "Harbour City")

    def test_a_number_can_be_an_id(self) -> None:
        data = sample.bundle()
        data["clubs"][0]["id"] = 7
        for comp in data["competitions"]:
            for season in comp["seasons"]:
                season["clubs"] = [7 if c == "harbour" else c for c in season.get("clubs", [])] or None
                for row in season.get("table", []):
                    if row["club"] == "harbour":
                        row["club"] = 7
        self.load(data)
        self.assertEqual(self.conn.execute("SELECT name FROM clubs WHERE club_id = 'manual:7'").fetchone()[0], "Harbour City")


if __name__ == "__main__":
    unittest.main()
