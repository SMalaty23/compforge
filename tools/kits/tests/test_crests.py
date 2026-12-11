"""The clubs' crests as the game names a club's badge (crests.json; Samer, 8 Dec 2026): every crest of
the kit library that a made club has, written as l<team id>.png, 256 x 256 on a see-through ground.
The library is made up (made_up.py): no crest of any club is in the repo."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from PIL import Image

from compforge_kits import CRESTS_FORMAT
from compforge_kits.cli import main
from compforge_kits.crests import CRESTS_DIR, CRESTS_NAME, crest_name, parse_crests
from compforge_kits.library import club_folder
from compforge_kits.manifest import KITS_DIR, MANIFEST_NAME
from compforge_kits.sample import KitError

from . import made_up
from .test_kitset import SIZE, kit_entry, manifest


def crest_list(*teams: tuple[int, str], edge: int = 256) -> dict[str, Any]:
    return {"format": CRESTS_FORMAT, "edge": edge, "clubs": [{"team": team, "name": name} for team, name in teams]}


class CrestsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.sample_dir = Path(cls.tmp.name) / "kit"
        made_up.write_sample(cls.sample_dir, size=SIZE)

    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.library = self.dir / "library"
        # Two clubs with a crest, one whose folder has none yet; a fourth has no folder at all.
        for club in ("20000 Club 20000", "20001 Club 20001"):
            made_up.write_library(self.library, club)
        (self.library / "clubs" / "20002 Club 20002").mkdir()
        self.export = self.dir / "compforge-20261208-120000"
        self.export.mkdir()

    def run_cli(self, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--sample", str(self.sample_dir), "--library", str(self.library), *args])
        return code, out.getvalue(), err.getvalue()

    def write(self, name: str, data: Any) -> Path:
        path = self.export / name
        path.write_text(json.dumps(data), encoding="utf-8")
        return path

    def test_every_crest_of_the_library_is_written_as_l_and_the_team_id(self) -> None:
        self.write(CRESTS_NAME, crest_list((20000, "Club 20000"), (20001, "Club 20001"), (20002, "Club 20002"), (20003, "Club 20003")))
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        crests = self.export / CRESTS_DIR
        self.assertEqual(sorted(p.name for p in crests.iterdir()), ["l20000.png", "l20001.png"])
        with Image.open(crests / "l20000.png") as crest:
            self.assertEqual((crest.size, crest.mode), ((256, 256), "RGBA"))
            alpha = crest.getchannel("A")
            # See-through round it, the crest in the middle, as large as the margin lets it be.
            self.assertEqual([alpha.getpixel(p) for p in ((0, 0), (255, 0), (0, 255), (255, 255))], [0, 0, 0, 0])
            self.assertEqual(alpha.getpixel((128, 128)), 255)
            box = alpha.getbbox()
            assert box is not None
            self.assertEqual(max(box[2] - box[0], box[3] - box[1]), 256 - 2 * 12)
        self.assertIn(f"Wrote the crests of 2 clubs into {crests} (l20000.png, l20001.png), 256x256 on a see-through ground, for FET.", out)
        self.assertIn("No crest.png in the kit library", out)
        self.assertIn("for: Club 20002 (20002), Club 20003 (20003).", out)
        # No kits were asked for, so none were painted.
        self.assertFalse((self.export / KITS_DIR).exists())

    def test_kits_and_crests_are_made_by_one_run(self) -> None:
        self.write(MANIFEST_NAME, manifest(kit_entry(20000, 0)))
        self.write(CRESTS_NAME, crest_list((20000, "Club 20000")))
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        self.assertTrue((self.export / KITS_DIR / "club 20000_20000/home_0_0/jersey" / "crest_20000_0_0_color.png").is_file())
        self.assertTrue((self.export / CRESTS_DIR / "l20000.png").is_file())
        self.assertIn("Painted 1 kit of 1 team", out)
        # A list of kits with no kit in it still has the crests written.
        self.write(MANIFEST_NAME, manifest())
        code, out, err = self.run_cli("paint", str(self.export), "--again")
        self.assertEqual((code, err), (0, ""))
        self.assertIn("asks for no kits", out)
        self.assertIn("Wrote the crests of 1 club", out)

    def test_the_list_itself_can_be_given(self) -> None:
        path = self.write(CRESTS_NAME, crest_list((20001, "Club 20001")))
        self.write(MANIFEST_NAME, manifest(kit_entry(20000, 0)))
        code, _out, err = self.run_cli("paint", str(path))
        self.assertEqual((code, err), (0, ""))
        self.assertTrue((self.export / CRESTS_DIR / "l20001.png").is_file())
        self.assertFalse((self.export / KITS_DIR).exists(), "given the list of crests, only the crests are written")

    def test_nothing_is_written_over_and_a_bad_crest_stops_everything(self) -> None:
        self.write(CRESTS_NAME, crest_list((20000, "Club 20000"), (20001, "Club 20001")))
        (self.export / CRESTS_DIR).mkdir()
        (self.export / CRESTS_DIR / "l20001.png").write_bytes(b"kept")
        code, _out, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Club 20001 (20001): its crest is written already", err)
        self.assertFalse((self.export / CRESTS_DIR / "l20000.png").exists(), "the crest before it was not written either")
        code, _out, err = self.run_cli("paint", str(self.export), "--again")
        self.assertEqual((code, err), (0, ""))
        self.assertNotEqual((self.export / CRESTS_DIR / "l20001.png").read_bytes(), b"kept")

        # A crest.png with no see-through ground is one the kit maker refuses, as it refuses it for a kit.
        Image.new("RGB", (100, 100), (200, 0, 0)).save(self.library / "clubs" / "20002 Club 20002" / "crest.png")
        self.write(MANIFEST_NAME, manifest(kit_entry(20000, 0)))
        self.write(CRESTS_NAME, crest_list((20002, "Club 20002")))
        code, out, err = self.run_cli("paint", str(self.export), "--again")
        self.assertEqual(code, 1)
        self.assertIn("Nothing was painted: 1 crest cannot be written from the kit library", err)
        self.assertIn("Club 20002 (20002): the crest has no see-through background", err)
        self.assertFalse((self.export / CRESTS_DIR / "l20002.png").exists())
        self.assertFalse((self.export / KITS_DIR).exists(), "nor was any kit painted")
        self.assertEqual(out, "")

    def test_a_list_that_is_wrong_is_said_in_a_sentence(self) -> None:
        for data, said in (
            ({"format": "compforge-crests/9", "edge": 256, "clubs": []}, "not a list of crests the tool can read"),
            (crest_list(edge=5), "\"edge\" has to be a whole number of pixels from 16 to 4096"),
            ({"format": CRESTS_FORMAT, "edge": 256}, "names no clubs"),
            ({"format": CRESTS_FORMAT, "edge": 256, "clubs": [{"team": "20000"}]}, "Club 1 of the list of crests has to have a team id"),
            (crest_list((20000, "A"), (20000, "B")), "Team 20000 is in the list of crests twice"),
        ):
            with self.assertRaises(KitError) as caught:
                parse_crests(data)
            self.assertIn(said, str(caught.exception))

    def test_a_clubs_folder_is_found_by_its_team_id(self) -> None:
        self.assertEqual(club_folder(self.library, 20001), self.library / "clubs" / "20001 Club 20001")
        self.assertIsNone(club_folder(self.library, 2000))
        self.assertIsNone(club_folder(self.dir / "nowhere", 20001))
        self.assertEqual(crest_name(20001), "l20001.png")


if __name__ == "__main__":
    unittest.main()
