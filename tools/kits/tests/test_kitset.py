"""A painted kit's whole set of files, the list of kits an export asks for, and the two commands that paint."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from PIL import Image

from compforge_kits import MANIFEST_FORMAT
from compforge_kits.cli import main
from compforge_kits.design import Design
from compforge_kits.kitset import blank_badge, kit_folder, write_kit
from compforge_kits.manifest import KITS_DIR, MANIFEST_NAME, parse_manifest, read_manifest
from compforge_kits.paint import Painter
from compforge_kits.sample import KIT_FILES, KitError, KitRef, file_name

from . import made_up

RED, WHITE, BLACK = (204, 0, 0), (255, 255, 255), (17, 17, 17)
SIZE = 512


def kit_entry(team: int, slot: int, **more: Any) -> dict[str, Any]:
    return {"team": team, "slot": slot, "year": 0, "name": f"Club {team}", "pattern": "plain", "colors": {"body": "#cc0000", "second": "#ffffff", "trim": "#111111"}, **more}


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

    def setUp(self) -> None:
        self.out = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def test_a_kit_is_every_file_the_sample_has_under_its_own_name(self) -> None:
        kit = KitRef(20000, 0, 0)
        written = write_kit(self.painter, kit, Design("stripes", RED, WHITE, BLACK), self.out)
        self.assertEqual(len(written), 18)
        folder = self.out / "20000"
        self.assertEqual(kit_folder(self.out, kit), folder)
        self.assertEqual(sorted(p.name for p in folder.iterdir()), sorted(file_name(part, kit, m) for part, m in KIT_FILES))
        self.assertIn("jersey_20000_0_0_color.png", {p.name for p in written})

    def test_the_maps_of_seams_and_weave_are_the_samples_byte_for_byte(self) -> None:
        kit = KitRef(20000, 2, 0)
        write_kit(self.painter, kit, Design("plain", RED, WHITE, BLACK), self.out)
        folder = self.out / "20000"
        taken_over = [(part, m) for part, m in KIT_FILES if part in ("jersey", "weave_jersey") and m != "color"]
        self.assertEqual(len(taken_over), 11)
        for part, texture_map in taken_over:
            self.assertEqual((folder / file_name(part, kit, texture_map)).read_bytes(), self.sample.path(part, texture_map).read_bytes(), f"{part} {texture_map}")

    def test_the_shirt_is_painted_at_the_samples_size(self) -> None:
        kit = KitRef(20001, 1, 0)
        write_kit(self.painter, kit, Design("plain", RED, WHITE, BLACK), self.out)
        with Image.open(self.out / "20001" / "jersey_20001_1_0_color.png") as shirt:
            self.assertEqual((shirt.mode, shirt.size), ("RGB", (SIZE * 2, SIZE * 2)))
            self.assertEqual(shirt.getpixel((SIZE, int(SIZE * 1.6))), RED)

    def test_crest_and_logo_are_blank(self) -> None:
        kit = KitRef(20000, 0, 0)
        write_kit(self.painter, kit, Design("plain", RED, WHITE, BLACK), self.out)
        for part in ("crest", "brand_jersey"):
            with Image.open(self.out / "20000" / file_name(part, kit, "color")) as badge, self.sample.open(part, "color") as stock:
                self.assertEqual((badge.mode, badge.size), ("RGBA", stock.size))
                self.assertEqual(badge.getchannel("A").getextrema(), (0, 0), "see-through everywhere")

    def test_a_blank_badge_is_each_map_without_the_badge(self) -> None:
        # Like the real crest: a flag on a see-through ground, relief along its edge.
        color = Image.new("RGBA", (16, 16), (134, 134, 134, 0))
        color.paste((200, 16, 47, 255), (4, 4, 12, 12))
        normal = Image.new("RGBA", (16, 16), (127, 127, 0, 255))
        normal.paste((127, 151, 0, 255), (4, 4, 12, 5))
        coeff = Image.new("RGBA", (8, 8), (52, 51, 0, 0))
        self.assertEqual(blank_badge(color, "color").getcolors(), [(256, (134, 134, 134, 0))])
        self.assertEqual(blank_badge(normal, "normal").getcolors(), [(256, (127, 127, 0, 255))])
        self.assertEqual(blank_badge(coeff, "coeff").getcolors(), [(64, (52, 51, 0, 0))])
        # A colour map with no see-through pixel at all still gives a see-through badge.
        self.assertEqual(blank_badge(Image.new("RGBA", (4, 4), (9, 9, 9, 255)), "color").getcolors(), [(16, (0, 0, 0, 0))])

    def test_nothing_is_written_over(self) -> None:
        kit = KitRef(20000, 0, 0)
        write_kit(self.painter, kit, Design("plain", RED, WHITE, BLACK), self.out)
        shirt = self.out / "20000" / "jersey_20000_0_0_color.png"
        before = shirt.read_bytes()
        with self.assertRaisesRegex(KitError, "already holds .* and 17 more of this kit"):
            write_kit(self.painter, kit, Design("plain", WHITE, RED, BLACK), self.out)
        self.assertEqual(shirt.read_bytes(), before)
        write_kit(self.painter, kit, Design("plain", WHITE, RED, BLACK), self.out, again=True)
        self.assertNotEqual(shirt.read_bytes(), before)

    def test_a_small_painter_writes_no_kit(self) -> None:
        with self.assertRaisesRegex(KitError, "written at the sample's own size"):
            write_kit(Painter(self.sample, size=128), KitRef(20000, 0, 0), Design("plain", RED, WHITE, BLACK), self.out)
        self.assertFalse((self.out / "20000").exists())


class ManifestTest(unittest.TestCase):
    def test_a_list_of_kits_is_read(self) -> None:
        read = parse_manifest(manifest(kit_entry(20000, 0), kit_entry(20000, 1, pattern="hoops", shorts="#ffffff"), kit_entry(20001, 2, name="")))
        self.assertEqual(read.sample, made_up.KIT)
        self.assertEqual([order.kit for order in read.kits], [KitRef(20000, 0, 0), KitRef(20000, 1, 0), KitRef(20001, 2, 0)])
        self.assertEqual(read.kits[1].design.pattern, "hoops")
        self.assertEqual([order.label for order in read.kits], ["Club 20000 (home)", "Club 20000 (away)", "team 20001 (goalkeeper)"])
        self.assertIsNone(parse_manifest(manifest(sample=None)).sample)

    def test_what_is_wrong_is_said_in_a_sentence(self) -> None:
        cases: list[tuple[Any, str]] = [
            ({"format": "something-else/9", "kits": []}, "not a list of kits the tool can read"),
            ([], "not a list of kits"),
            ({"format": MANIFEST_FORMAT}, "names no kits"),
            (manifest(kit_entry(20000, 0), kit_entry(20000, 0)), r"Club 20000 \(home\) is in the list twice"),
            (manifest({**kit_entry(20000, 0), "team": "20000"}), "Kit 1: \"team\" has to be a whole number"),
            (manifest({**kit_entry(20000, 0), "slot": -1}), "Kit 1: \"slot\""),
            (manifest({**kit_entry(20000, 0), "year": True}), "Kit 1: \"year\""),
            (manifest({**kit_entry(20000, 0), "colors": {"body": "red"}}), r"Kit 1 \(Club 20000\): the body colour"),
            (manifest("a kit"), "Kit 1 has to be an object"),
            ({**manifest(kit_entry(20000, 0)), "sample": {"team": 1}}, "The sample: \"slot\""),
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

    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.export = self.dir / "compforge-20261206-120000"
        self.export.mkdir()

    def run_cli(self, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--sample", str(self.sample_dir), *args])
        return code, out.getvalue(), err.getvalue()

    def write_manifest(self, data: Any) -> Path:
        path = self.export / MANIFEST_NAME
        path.write_text(json.dumps(data), encoding="utf-8")
        return path

    def test_paint_puts_every_kit_of_an_export_into_a_folder_per_team(self) -> None:
        self.write_manifest(manifest(kit_entry(20000, 0), kit_entry(20000, 1), kit_entry(20000, 2), kit_entry(20001, 0, name="Zamalek SC")))
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        kits = self.export / KITS_DIR
        self.assertEqual(sorted(p.name for p in kits.iterdir()), ["20000", "20001"])
        self.assertEqual(len(list((kits / "20000").iterdir())), 54)
        self.assertEqual(len(list((kits / "20001").iterdir())), 18)
        self.assertIn("20000  Club 20000: home, away, goalkeeper", out)
        self.assertIn("20001  Zamalek SC: home", out)
        self.assertIn("Painted 4 kits of 2 teams", out)
        self.assertIn("72 files", out)
        self.assertIn("Shirts only", out)

    def test_paint_takes_the_list_itself_and_another_place_to_write(self) -> None:
        path = self.write_manifest(manifest(kit_entry(20000, 0)))
        code, _, err = self.run_cli("paint", str(path), "--out", str(self.dir / "elsewhere"))
        self.assertEqual((code, err), (0, ""))
        self.assertTrue((self.dir / "elsewhere" / "20000" / "jersey_20000_0_0_color.png").is_file())
        self.assertFalse((self.export / KITS_DIR).exists())

    def test_an_export_is_painted_whole_or_not_at_all(self) -> None:
        self.write_manifest(manifest(kit_entry(20000, 0), kit_entry(20001, 0)))
        (self.export / KITS_DIR / "20001").mkdir(parents=True)
        (self.export / KITS_DIR / "20001" / "jersey_20001_0_0_taa.png").write_bytes(b"kept")
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Club 20001 (home) is painted already", err)
        self.assertFalse((self.export / KITS_DIR / "20000").exists(), "the kit before it was not painted either")
        code, _, err = self.run_cli("paint", str(self.export), "--again")
        self.assertEqual((code, err), (0, ""))
        self.assertNotEqual((self.export / KITS_DIR / "20001" / "jersey_20001_0_0_taa.png").read_bytes(), b"kept")

    def test_kits_made_for_another_sample_are_refused(self) -> None:
        self.write_manifest(manifest(kit_entry(20000, 0), sample=KitRef(111130, 1, 0)))
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("made for the sample kit 111130_1_0", err)
        self.assertIn("holds kit 4242_1_0", err)
        self.assertFalse((self.export / KITS_DIR).exists())

    def test_no_list_an_empty_list_and_a_bad_one(self) -> None:
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn(f"There is no {MANIFEST_NAME}", err)
        self.write_manifest(manifest())
        code, out, err = self.run_cli("paint", str(self.export))
        self.assertEqual((code, err), (0, ""))
        self.assertIn("asks for no kits", out)
        self.write_manifest(manifest(kit_entry(20000, 0, pattern="tartan")))
        code, _, err = self.run_cli("paint", str(self.export))
        self.assertEqual(code, 1)
        self.assertIn("Kit 1 (Club 20000): There is no pattern 'tartan'", err)

    def test_preview_paints_each_design_flat_and_as_a_shirt(self) -> None:
        designs = self.dir / "designs.json"
        designs.write_text(json.dumps({"designs": [{"key": "ab-1", **kit_entry(1, 0)}, {"key": "cd_2", "pattern": "sash", "colors": {"body": "#ffffff", "second": "#cc0000"}}]}), encoding="utf-8")
        code, out, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"), "--size", "128")
        self.assertEqual((code, err), (0, ""))
        self.assertIn("Painted 2 designs", out)
        self.assertEqual(sorted(p.name for p in (self.dir / "preview").iterdir()), ["ab-1-flat.png", "ab-1-shirt.png", "cd_2-flat.png", "cd_2-shirt.png"])
        with Image.open(self.dir / "preview" / "ab-1-flat.png") as flat, Image.open(self.dir / "preview" / "ab-1-shirt.png") as shirt:
            self.assertEqual((flat.mode, flat.size), ("RGB", (128, 128)))
            self.assertEqual(shirt.mode, "RGBA")

    def test_preview_refuses_a_key_that_is_no_file_name_and_a_size_out_of_range(self) -> None:
        designs = self.dir / "designs.json"
        designs.write_text(json.dumps({"designs": [{"key": "../up", **kit_entry(1, 0)}]}), encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"))
        self.assertEqual(code, 1)
        self.assertIn("Design 1 needs a \"key\"", err)
        designs.write_text(json.dumps({"designs": [{"key": "a", **kit_entry(1, 0)}]}), encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"), "--size", "5000")
        self.assertEqual(code, 1)
        self.assertIn("64 to 2048", err)
        designs.write_text("[]", encoding="utf-8")
        code, _, err = self.run_cli("preview", str(designs), "--out", str(self.dir / "preview"))
        self.assertEqual(code, 1)
        self.assertIn("names no designs", err)
        self.assertFalse((self.dir / "preview").exists())


if __name__ == "__main__":
    unittest.main()
