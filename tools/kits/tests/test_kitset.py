"""A real kit's whole set of files, the list of kits an export asks for, and the two commands that paint."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from unittest.mock import patch
from compforge_kits.lower import LOWER_FILES, LowerSet
from pathlib import Path
from typing import Any

from PIL import Image

from compforge_kits import MANIFEST_FORMAT
from compforge_kits.badge import make_badge
from compforge_kits.cli import main
from compforge_kits.design import Design
from compforge_kits.kitset import kit_folder, write_kit
from compforge_kits.manifest import KITS_DIR, MANIFEST_NAME, OLD_FORMAT, SponsorOrder, parse_manifest, read_manifest
from compforge_kits.paint import Painter
from compforge_kits.sample import KIT_FILES, KitError, KitRef, file_name

from . import made_up

RED, WHITE, BLACK = (204, 0, 0), (255, 255, 255), (17, 17, 17)
SIZE = 512


def kit_entry(team: int, slot: int, **more: Any) -> dict[str, Any]:
    club = f"{team} Club {team}"
    return {
        "team": team, "slot": slot, "year": 0, "name": f"Club {team}", "pattern": "plain",
        "colors": {"body": "#cc0000", "second": "#ffffff", "trim": "#111111"},
        **made_up.pieces(club), **more,
    }


def manifest(*kits: dict[str, Any], sample: KitRef | None = made_up.KIT) -> dict[str, Any]:
    data: dict[str, Any] = {"format": MANIFEST_FORMAT, "kits": list(kits)}
    if sample is not None:
        data["sample"] = {"team": sample.team, "slot": sample.slot, "year": sample.year}
    return data


class KitSetTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.sample = made_up.write_sample(Path(cls.tmp.name) / "kit", size=SIZE)
        cls.painter = Painter(cls.sample)
        cls.crest = make_badge(made_up.crest_picture(), cls.sample, "crest", "the crest")
        cls.maker = make_badge(made_up.logo_picture(), cls.sample, "brand_jersey", "the maker's logo", (255, 255, 255))

    def setUp(self) -> None:
        self.out = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def write(self, kit: KitRef, design: Design, again: bool = False) -> list[Path]:
        return write_kit(self.painter, kit, design, self.out, crest=self.crest, maker=self.maker, again=again)

    def test_names_are_safe_and_keep_spaces_and_accents(self) -> None:
        kit = KitRef(20000, 1, 0)
        self.assertEqual(kit_folder(self.out, kit, "ES Sétif").name, "es sétif_20000")
        for name in ("../X", "a:b/c", "A\\B", "CON.txt", ".."):
            folder = kit_folder(self.out, kit, name)
            self.assertEqual(folder.parent, self.out)
            self.assertTrue(folder.name.endswith("_20000"))
            self.assertNotRegex(folder.name, r'[<>:"/\\|?*]')

    def test_a_kit_is_every_file_the_sample_has_under_its_own_name(self) -> None:
        kit = KitRef(20000, 0, 0)
        written = self.write(kit, Design("stripes", RED, WHITE, BLACK))
        self.assertEqual(len(written), 19)
        folder = self.out / "team_20000"
        self.assertEqual(kit_folder(self.out, kit), folder)
        self.assertEqual(sorted(p.name for p in folder.rglob("*.png")), sorted([file_name(part, kit, m) for part, m in KIT_FILES] + ["j0_20000_0.png"]))
        self.assertIn("jersey_20000_0_0_color.png", {p.name for p in written})

    def test_the_maps_of_seams_weave_and_badge_material_are_the_samples_byte_for_byte(self) -> None:
        kit = KitRef(20000, 2, 0)
        self.write(kit, Design("plain", RED, WHITE, BLACK))
        folder = self.out / "team_20000"
        taken_over = [(part, m) for part, m in KIT_FILES if m not in ("color", "normal") or part in ("jersey", "weave_jersey")]
        taken_over = [(part, m) for part, m in taken_over if not (part == "jersey" and m == "color")]
        self.assertEqual(len(taken_over), 13)
        for part, texture_map in taken_over:
            self.assertEqual((folder / "goalie_home_2_0/jersey" / file_name(part, kit, texture_map)).read_bytes(), self.sample.path(part, texture_map).read_bytes(), f"{part} {texture_map}")

    def test_the_shirt_is_painted_at_the_samples_size(self) -> None:
        kit = KitRef(20001, 1, 0)
        self.write(kit, Design("plain", RED, WHITE, BLACK))
        with Image.open(self.out / "team_20001" / "away_1_0/jersey/jersey_20001_1_0_color.png") as shirt:
            self.assertEqual((shirt.mode, shirt.size), ("RGB", (SIZE * 2, SIZE * 2)))
            self.assertEqual(shirt.getpixel((SIZE, int(SIZE * 1.6))), RED)

    def test_crest_and_logo_are_made_from_their_pictures(self) -> None:
        kit = KitRef(20000, 0, 0)
        self.write(kit, Design("plain", RED, WHITE, BLACK))
        for part, badge in (("crest", self.crest), ("brand_jersey", self.maker)):
            for texture_map, image in (("color", badge.color), ("normal", badge.normal)):
                with Image.open(self.out / "team_20000/home_0_0/jersey" / file_name(part, kit, texture_map)) as written:
                    self.assertEqual((written.mode, written.size), ("RGBA", image.size), f"{part} {texture_map}")
                    self.assertEqual(written.tobytes(), image.tobytes(), f"{part} {texture_map}")
        with Image.open(self.out / "team_20000/home_0_0/jersey" / file_name("crest", kit, "color")) as crest:
            self.assertGreater(crest.getchannel("A").getextrema()[1], 0, "the crest is there")

    def test_nothing_is_written_over(self) -> None:
        kit = KitRef(20000, 0, 0)
        self.write(kit, Design("plain", RED, WHITE, BLACK))
        shirt = self.out / "team_20000" / "home_0_0/jersey/jersey_20000_0_0_color.png"
        before = shirt.read_bytes()
        with self.assertRaisesRegex(KitError, "already holds .* and 18 more of this kit"):
            self.write(kit, Design("plain", WHITE, RED, BLACK))
        self.assertEqual(shirt.read_bytes(), before)
        self.write(kit, Design("plain", WHITE, RED, BLACK), again=True)
        self.assertNotEqual(shirt.read_bytes(), before)

    def test_a_small_painter_writes_no_kit(self) -> None:
        with self.assertRaisesRegex(KitError, "written at the sample's own size"):
            write_kit(Painter(self.sample, size=128), KitRef(20000, 0, 0), Design("plain", RED, WHITE, BLACK), self.out, crest=self.crest, maker=self.maker)
        self.assertFalse((self.out / "team_20000").exists())


def generated_entry(team: int, slot: int, **more: Any) -> dict[str, Any]:
    """A generated kit as kits.json lists it: a design, its number colour, and no pieces but what it has."""
    return {
        "team": team, "slot": slot, "year": 0, "name": f"Club {team}", "pattern": "hoops",
        "colors": {"body": "#cc0000", "second": "#ffffff", "trim": "#ffffff"}, "sponsors": [], "generated": True, **more,
    }


class ManifestTest(unittest.TestCase):
    def test_a_generated_kit_names_only_what_it_has(self) -> None:
        read = parse_manifest(manifest(generated_entry(20000, 0), generated_entry(20000, 1, crest="clubs/20000 Club 20000/crest.png")))
        first, second = read.kits
        self.assertEqual((first.generated, first.reference, first.crest, first.maker, first.sponsors), (True, None, None, None, ()))
        self.assertEqual(second.crest, "clubs/20000 Club 20000/crest.png")
        for bad, message in (
            (generated_entry(20000, 0, generated="yes"), "\"generated\" is true or false"),
            (generated_entry(20000, 0, crest="crest.png"), "the crest 'crest.png' is not a place"),
            (generated_entry(20000, 0, maker="makers/Maker.png"), "\"maker\" has to be an object"),
        ):
            with self.assertRaisesRegex(KitError, message):
                parse_manifest(manifest(bad))
        # A kit that is not generated still names every piece.
        with self.assertRaisesRegex(KitError, "the picture of the real kit None is not a place"):
            parse_manifest(manifest({k: v for k, v in kit_entry(20000, 0).items() if k != "reference"}))

    def test_a_list_of_kits_is_read_with_its_pieces(self) -> None:
        read = parse_manifest(manifest(
            kit_entry(20000, 0),
            kit_entry(20000, 1, pattern="hoops", shorts="#ffffff", maker={"logo": "makers/Maker.png", "color": "#FFFFFF"}, sponsors=[]),
            kit_entry(20001, 2, name="", sponsors=[{"logo": "sponsors/Sponsor.png", "on": "sleeve_left", "color": "#ffd700"}]),
        ))
        self.assertEqual(read.sample, made_up.KIT)
        self.assertEqual([order.kit for order in read.kits], [KitRef(20000, 0, 0), KitRef(20000, 1, 0), KitRef(20001, 2, 0)])
        self.assertEqual(read.kits[1].design.pattern, "hoops")
        self.assertEqual([order.label for order in read.kits], ["Club 20000 (home)", "Club 20000 (away)", "team 20001 (goalkeeper)"])
        first = read.kits[0]
        self.assertEqual((first.reference, first.crest, first.maker, first.maker_color), ("clubs/20000 Club 20000/home.jpg", "clubs/20000 Club 20000/crest.png", "makers/Maker.png", None))
        self.assertEqual(first.sponsors, (SponsorOrder("sponsors/Sponsor.png", "front", 0.5, 0.4),))
        self.assertEqual((read.kits[1].maker_color, read.kits[1].sponsors), ((255, 255, 255), ()))
        # A sponsor that does not say how wide or where is as wide and where the engine puts it.
        self.assertEqual(read.kits[2].sponsors, (SponsorOrder("sponsors/Sponsor.png", "sleeve_left", 0.3, 0.5, (255, 215, 0)),))
        self.assertIsNone(parse_manifest(manifest(sample=None)).sample)

    def test_what_is_wrong_is_said_in_a_sentence(self) -> None:
        cases: list[tuple[Any, str]] = [
            ({"format": "something-else/9", "kits": []}, "not a list of kits the tool can read"),
            ({"format": OLD_FORMAT, "kits": []}, r"in the old form \(compforge-kits/1\): its kits were painted by rule .* Export again from CompForge"),
            ([], "not a list of kits"),
            ({"format": MANIFEST_FORMAT}, "names no kits"),
            (manifest(kit_entry(20000, 0), kit_entry(20000, 0)), r"Club 20000 \(home\) is in the list twice"),
            (manifest({**kit_entry(20000, 0), "team": "20000"}), "Kit 1: \"team\" has to be a whole number"),
            (manifest({**kit_entry(20000, 0), "slot": -1}), "Kit 1: \"slot\""),
            (manifest({**kit_entry(20000, 0), "year": True}), "Kit 1: \"year\""),
            (manifest({**kit_entry(20000, 0), "colors": {"body": "red"}}), r"Kit 1 \(Club 20000\): the body colour"),
            (manifest("a kit"), "Kit 1 has to be an object"),
            ({**manifest(kit_entry(20000, 0)), "sample": {"team": 1}}, "The sample: \"slot\""),
            (manifest({k: v for k, v in kit_entry(20000, 0).items() if k != "crest"}), r"Kit 1 \(Club 20000\): the crest None is not a place in the kit library"),
            (manifest(kit_entry(20000, 0, reference="home.jpg")), r"the picture of the real kit 'home.jpg' is not a place in the kit library; write it as clubs/"),
            (manifest(kit_entry(20000, 0, maker="makers/Maker.png")), r"Kit 1 \(Club 20000\) names no maker's logo"),
            (manifest(kit_entry(20000, 0, maker={"logo": "makers/Maker.png", "color": "white"})), "the colour of the maker's logo"),
            (manifest(kit_entry(20000, 0, sponsors=None)), r"\"sponsors\" has to be a list; an empty one says that the kit has none"),
            (manifest(kit_entry(20000, 0, sponsors=[{"logo": "sponsors/Sponsor.png", "on": "chest"}])), r"sponsor 1 is on 'chest'; a sponsor is on one of front, back, sleeve_left, sleeve_right"),
            (manifest(kit_entry(20000, 0, sponsors=[{"logo": "sponsors/Sponsor.png", "on": "front", "width": 0}])), r"sponsor 1: \"width\" is a number from 0.05 to 1, not 0"),
            (manifest(kit_entry(20000, 0, sponsors=[{"logo": "Sponsor.png", "on": "front"}])), r"sponsor 1: the logo 'Sponsor.png' is not a place"),
        ]
        for data, message in cases:
            with self.assertRaisesRegex(KitError, message):
                parse_manifest(data)

    def test_a_file_that_is_not_there_or_not_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(KitError, "cannot be read"):
                read_manifest(Path(tmp) / "kits.json")
            (Path(tmp) / "kits.json").write_text("{ not json", encoding="utf-8")
            with self.assertRaisesRegex(KitError, "is not JSON"):
                read_manifest(Path(tmp) / "kits.json")


class PaintCommandTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.sample_dir = Path(cls.tmp.name) / "kit"
        made_up.write_sample(cls.sample_dir, size=SIZE)
        cls.library = Path(cls.tmp.name) / "library"
        for club in ("20000 Club 20000", "20001 Club 20001", "1 Club 1"):
            made_up.write_library(cls.library, club)

    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.export = self.dir / "compforge-20261206-120000"
        self.export.mkdir()

    def run_cli(self, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--sample", str(self.sample_dir), "--library", str(self.library), *args])
        return code, out.getvalue(), err.getvalue()

    def write_manifest(self, data: Any) -> Path:
        path = self.export / MANIFEST_NAME
        path.write_text(json.dumps(data), encoding="utf-8")
        return path

    def test_complete_home_sample_paints_every_slot_and_protects_existing_files(self) -> None:
        home = self.dir / "kit_0" / "home_0_0"
        for part, kind in LOWER_FILES:
            path = LowerSet.source(home, part, kind)
            path.parent.mkdir(parents=True, exist_ok=True)
            image = Image.new("RGB", (32, 16), (230, 230, 230))
            image.putpixel((0, 0), (100, 100, 100))
            image.save(path)
        colors = dict(body="#ffffff", shorts="#223344", socks="#567890", shortsTrim="#ff0000", socksTrim="#00ff00")
        self.write_manifest(manifest(*(generated_entry(20000, i, pattern=pattern, colors=colors)
                                       for i, pattern in enumerate(("quarters", "pinstripes", "checks")))))
        with patch("compforge_kits.cli.REPO", self.dir), patch("compforge_kits.cli.default_sample", return_value=self.sample_dir):
            folder = self.export / KITS_DIR / "club 20000_20000"
            folder.mkdir(parents=True)
            existing = folder / "goalie_home_2_0/socks/socks_20000_2_0_color.png"
            existing.parent.mkdir(parents=True)
            existing.write_bytes(b"untouched")
            self.assertNotEqual(self.run_cli("paint", str(self.export))[0], 0)
            self.assertEqual(list(folder.rglob("*.png")), [existing])
            self.assertEqual(existing.read_bytes(), b"untouched")
            existing.unlink()
            code, out, err = self.run_cli("paint", str(self.export))
            self.assertEqual((code, err), (0, ""))
            self.assertIn("117 files", out)
            for slot in range(3):
                kit = KitRef(20000, slot, 0)
                slot_dir = folder / ("home_0_0", "away_1_0", "goalie_home_2_0")[slot]
                self.assertEqual({p.name for p in slot_dir.iterdir()}, {"jersey", "shorts", "socks"})
                self.assertEqual([len(list((slot_dir / g).iterdir())) for g in ("jersey", "shorts", "socks")], [18, 12, 8])
                for part, main, channel in (("shorts", (34,51,68), 0), ("socks", (86,120,144), 1)):
                    with Image.open(slot_dir / part / file_name(part, kit, "color")) as painted:
                        self.assertEqual(painted.getpixel((1, 1)), main)
                        self.assertGreater(painted.getpixel((0, 0))[channel], 200)
                    self.assertEqual((slot_dir / part / file_name(part, kit, "normal")).read_bytes(),
                                     LowerSet.source(home, part, "normal").read_bytes())
            LowerSet.source(home, "socks", "taa").unlink()
            self.assertRaises(KitError, LowerSet.load, home)

    def test_a_minikit_alone_protects_the_whole_batch(self) -> None:
        self.write_manifest(manifest(generated_entry(20000, 0), generated_entry(20000, 2)))
        folder = self.export / KITS_DIR / "club 20000_20000"
        folder.mkdir(parents=True)
        existing = folder / "j2_20000_0.png"
        existing.write_bytes(b"keep")
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertNotEqual(code, 0)
        self.assertIn(existing.name, err)
        self.assertEqual(list(folder.rglob("*.png")), [existing])
        self.assertEqual(existing.read_bytes(), b"keep")

    def test_generated_kits_are_painted_with_a_crest_when_there_is_one_and_a_blank_logo(self) -> None:
        self.write_manifest(manifest(
            generated_entry(20000, 0, crest="clubs/20000 Club 20000/crest.png"),
            generated_entry(20000, 1, pattern="halves"),
            generated_entry(20000, 2, pattern="plain", colors={"body": "#ffd700"}),
        ))
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        self.assertIn("20000  Club 20000: home, away, goalkeeper", out)
        self.assertIn("3 of them are generated kits", out)
        folder = self.export / KITS_DIR / "club 20000_20000"
        self.assertEqual(len(list(folder.rglob("*.png"))), 57)
        for slot in range(3):
            with Image.open(folder / f"j{slot}_20000_0.png") as mini:
                self.assertEqual((mini.size, mini.mode), ((512, 512), "RGBA"))
                self.assertEqual(mini.getpixel((0, 0))[3], 0)
                self.assertEqual(mini.getpixel((256, 250))[3], 255)
        with Image.open(folder / "home_0_0/jersey/crest_20000_0_0_color.png") as crest:
            self.assertGreater(crest.getchannel("A").getextrema()[1], 0, "the home kit has its club's crest")
        for slot in (1, 2):
            jersey = folder / ("away_1_0" if slot == 1 else "goalie_home_2_0") / "jersey"
            with Image.open(jersey / f"crest_20000_{slot}_0_color.png") as crest, Image.open(jersey / f"brand_jersey_20000_{slot}_0_color.png") as logo:
                self.assertEqual(crest.getchannel("A").getextrema(), (0, 0), "no crest named: a see-through one")
                self.assertEqual(logo.getchannel("A").getextrema(), (0, 0), "no maker's logo: a see-through one")
        with Image.open(folder / "home_0_0/jersey/brand_jersey_20000_0_0_normal.png") as normal:
            self.assertEqual(len(normal.getcolors() or []), 1, "a blank logo's relief is flat")

    def test_paint_puts_every_kit_of_an_export_into_a_folder_per_team(self) -> None:
        self.write_manifest(manifest(kit_entry(20000, 0), kit_entry(20000, 1), kit_entry(20000, 2), kit_entry(20001, 0, name="Zamalek SC")))
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        kits = self.export / KITS_DIR
        self.assertEqual(sorted(p.name for p in kits.iterdir()), ["club 20000_20000", "zamalek sc_20001"])
        self.assertEqual(len(list((kits / "club 20000_20000").rglob("*.png"))), 57)
        self.assertEqual(len(list((kits / "zamalek sc_20001").rglob("*.png"))), 19)
        self.assertIn("20000  Club 20000: home, away, goalkeeper", out)
        self.assertIn("20001  Zamalek SC: home", out)
        self.assertIn("Painted 4 kits of 2 teams", out)
        self.assertIn("76 files", out)
        self.assertIn("Shirts only", out)
        self.assertNotIn("blank", out)
        with Image.open(kits / "club 20000_20000" / "home_0_0/jersey/crest_20000_0_0_color.png") as crest:
            self.assertGreater(crest.getchannel("A").getextrema()[1], 0, "a crest, not a blank one")

    def test_paint_takes_the_list_itself_and_another_place_to_write(self) -> None:
        path = self.write_manifest(manifest(kit_entry(20000, 0)))
        code, _, err = self.run_cli("paint", str(path), "--out", str(self.dir / "elsewhere"))
        self.assertEqual((code, err), (0, ""))
        self.assertTrue((self.dir / "elsewhere" / "club 20000_20000" / "home_0_0/jersey/jersey_20000_0_0_color.png").is_file())
        self.assertFalse((self.export / KITS_DIR).exists())

    def test_an_export_is_painted_whole_or_not_at_all(self) -> None:
        self.write_manifest(manifest(kit_entry(20000, 0), kit_entry(20001, 0)))
        (self.export / KITS_DIR / "club 20001_20001/home_0_0/jersey").mkdir(parents=True)
        (self.export / KITS_DIR / "club 20001_20001" / "home_0_0/jersey/jersey_20001_0_0_taa.png").write_bytes(b"kept")
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Club 20001 (home) is painted already", err)
        self.assertFalse((self.export / KITS_DIR / "club 20000_20000").exists(), "the kit before it was not painted either")
        code, _, err = self.run_cli("paint", str(self.export), "--again")
        self.assertEqual((code, err), (0, ""))
        self.assertNotEqual((self.export / KITS_DIR / "club 20001_20001" / "home_0_0/jersey/jersey_20001_0_0_taa.png").read_bytes(), b"kept")

    def test_a_piece_that_is_not_in_the_library_stops_everything_before_it_starts(self) -> None:
        self.write_manifest(manifest(
            kit_entry(20000, 0),
            kit_entry(20001, 0, crest="clubs/20001 Club 20001/badge.png"),
            kit_entry(20001, 1, sponsors=[{"logo": "sponsors/Nobody.png", "on": "front"}]),
        ))
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Nothing was painted: 2 kits cannot be made from the kit library", err)
        self.assertIn("Club 20001 (home): the crest is not in the kit library: there is no", err)
        self.assertIn("Club 20001 (away): the logo of sponsor 1 is not in the kit library", err)
        self.assertFalse((self.export / KITS_DIR).exists())
        self.assertEqual(out, "")

    def test_a_crest_that_is_no_badge_stops_everything_too(self) -> None:
        Image.new("RGB", (100, 100), (200, 0, 0)).save(self.library / "clubs" / "1 Club 1" / "square.png")
        self.write_manifest(manifest(kit_entry(1, 0, crest="clubs/1 Club 1/square.png")))
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Club 1 (home): the crest has no see-through background", err)
        self.assertFalse((self.export / KITS_DIR).exists())

    def test_kits_made_for_another_sample_are_refused(self) -> None:
        self.write_manifest(manifest(kit_entry(20000, 0), sample=KitRef(111130, 1, 0)))
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("made for the sample kit 111130_1_0", err)
        self.assertIn("holds kit 4242_1_0", err)
        self.assertFalse((self.export / KITS_DIR).exists())

    def test_no_list_an_empty_list_an_old_one_and_a_bad_one(self) -> None:
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn(f"There is no {MANIFEST_NAME}", err)
        self.write_manifest(manifest())
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        self.assertIn("asks for no kits", out)
        self.write_manifest({"format": OLD_FORMAT, "kits": []})
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("old form", err)
        self.write_manifest(manifest(kit_entry(20000, 0, pattern="tartan")))
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Kit 1 (Club 20000): There is no pattern 'tartan'", err)

    def test_preview_paints_each_design_flat_and_as_a_shirt(self) -> None:
        designs = self.dir / "designs.json"
        designs.write_text(json.dumps({"designs": [
            {"key": "ab-1", "pattern": "plain", "colors": {"body": "#cc0000"}},
            {"key": "cd_2", "pattern": "sash", "colors": {"body": "#ffffff", "second": "#cc0000"}},
            {"key": "ef-3", "pattern": "plain", "colors": {"body": "#cc0000"}, "crest": "clubs/1 Club 1/crest.png", "maker": {"logo": "makers/Maker.png", "color": "#ffffff"},
             "sponsors": [{"logo": "sponsors/Sponsor.png", "on": "front"}]},
        ]}), encoding="utf-8")
        code, out, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"), "--size", "128")
        self.assertEqual((code, err), (0, ""))
        self.assertIn("Painted 3 designs", out)
        names = sorted(p.name for p in (self.dir / "preview").iterdir())
        self.assertEqual(names, ["ab-1-flat.png", "ab-1-shirt.png", "cd_2-flat.png", "cd_2-shirt.png", "ef-3-flat.png", "ef-3-shirt.png"])
        with Image.open(self.dir / "preview" / "ab-1-flat.png") as flat, Image.open(self.dir / "preview" / "ab-1-shirt.png") as shirt:
            self.assertEqual((flat.mode, flat.size), ("RGB", (128, 128)))
            self.assertEqual(shirt.mode, "RGBA")
        # The sponsor is in the texture; crest and logo are only on the shirt to look at.
        with Image.open(self.dir / "preview" / "ab-1-flat.png") as plain, Image.open(self.dir / "preview" / "ef-3-flat.png") as sponsored:
            self.assertNotEqual(plain.tobytes(), sponsored.tobytes())
        with Image.open(self.dir / "preview" / "ab-1-shirt.png") as plain, Image.open(self.dir / "preview" / "ef-3-shirt.png") as dressed:
            self.assertNotEqual(plain.tobytes(), dressed.tobytes())

    def test_preview_refuses_a_key_that_is_no_file_name_a_size_out_of_range_and_a_piece_that_is_not_there(self) -> None:
        designs = self.dir / "designs.json"
        designs.write_text(json.dumps({"designs": [{"key": "../up", "pattern": "plain", "colors": {"body": "#cc0000"}}]}), encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"))
        self.assertEqual(code, 1)
        self.assertIn("Design 1 needs a \"key\"", err)
        designs.write_text(json.dumps({"designs": [{"key": "a", "pattern": "plain", "colors": {"body": "#cc0000"}}]}), encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"), "--size", "5000")
        self.assertEqual(code, 1)
        self.assertIn("64 to 2048", err)
        designs.write_text(json.dumps({"designs": [{"key": "a", "pattern": "plain", "colors": {"body": "#cc0000"}, "crest": "clubs/1 Club 1/gone.png"}]}), encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"))
        self.assertEqual(code, 1)
        self.assertIn("Design 1: the crest is not in the kit library", err)
        designs.write_text("[]", encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"))
        self.assertEqual(code, 1)
        self.assertIn("names no designs", err)
        self.assertFalse((self.dir / "preview").exists())


if __name__ == "__main__":
    unittest.main()
