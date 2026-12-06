"""Painting a shirt: the design's colours where they go, the sample's shading kept, the label left alone."""

from __future__ import annotations

import struct
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from compforge_kits.design import PATTERNS, Design, design_from_json, design_to_json, parse_color
from compforge_kits.mock import shirt_views
from compforge_kits.paint import Painter, save_png
from compforge_kits.patterns import HOOPS, STRIPES, Geometry, body_mask, measure, sleeve_mask
from compforge_kits.sample import KitError

from . import made_up

RED, WHITE, BLACK, GOLD = (204, 0, 0), (255, 255, 255), (17, 17, 17), (240, 200, 40)


def chunk_names(path: Path) -> list[bytes]:
    data = path.read_bytes()
    at, names = 8, []
    while at < len(data):
        length, kind = struct.unpack(">I4s", data[at : at + 8])
        names.append(kind)
        at += 12 + length
    return names


class PaintTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.sample = made_up.write_sample(Path(cls.tmp.name) / "kit", size=512)
        cls.painter = Painter(cls.sample)

    def at(self, picture: Image.Image, x: float, y: float) -> tuple[int, ...]:
        """The pixel at a place written as on a map 1024 pixels wide."""
        scale = picture.size[0] / 1024
        return picture.getpixel((int(x * scale), int(y * scale)))

    def place(self, across: float, down: float) -> tuple[float, float]:
        """A place on the shirt: `across` front widths right of its middle, `down` front lengths below the shoulder line."""
        g = self.painter.geometry
        return ((g.centre + across * g.width) * 1024, (g.shoulder + down * g.length) * 1024)

    def test_it_paints_at_the_samples_own_size(self) -> None:
        shirt = self.painter.paint(Design("plain", RED, WHITE, BLACK))
        self.assertEqual((shirt.mode, shirt.size), ("RGB", (1024, 1024)))
        self.assertEqual(self.painter.size, 1024)

    def test_a_plain_shirt_has_its_colours_where_they_go(self) -> None:
        shirt = self.painter.paint(Design("plain", RED, WHITE, BLACK))
        for x, y in ((512, 800), (512, 256), (150, 500), (870, 500), (300, 150), (726, 150), (512, 964), (850, 900)):
            self.assertEqual(self.at(shirt, x, y), RED, f"body at {x}, {y}")
        for x, y in ((12, 500), (1012, 500), (512, 525), (232, 150), (794, 150)):
            self.assertEqual(self.at(shirt, x, y), BLACK, f"trim at {x}, {y}")

    def test_the_label_is_the_samples_own(self) -> None:
        shirt = self.painter.paint(Design("plain", RED, WHITE, GOLD))
        self.assertEqual(self.at(shirt, 512, 1000), made_up.MARK)  # the game's mark
        self.assertEqual(self.at(shirt, 400, 1000), made_up.TRIM)  # the label around it, dark as on the sample
        self.assertEqual(self.at(shirt, 660, 1000), RED)  # and nothing of it beyond its own edge

    def test_the_samples_shading_is_kept(self) -> None:
        shirt = self.painter.paint(Design("plain", RED, WHITE, BLACK))
        # The patches are a little darker than the cloth on the sample: 206 against 222.
        patch = self.at(shirt, 90, 150)
        self.assertAlmostEqual(patch[0], 204 * 206 / 222, delta=2)
        self.assertEqual(patch[1:], (0, 0))
        # A seam is drawn as a darker line (205 against 222), and stays one.
        seam = self.at(shirt, 512, 68)
        self.assertLess(seam[0], 200)
        self.assertGreater(seam[0], 170)
        # A design in the sample's own colours gives the sample back, but for where trim runs on into no cloth.
        own = self.painter.paint(Design("plain", made_up.BASE, made_up.BASE, made_up.TRIM))
        stock = self.sample.open("jersey", "color")
        for x, y in ((512, 800), (90, 150), (512, 68), (150, 500), (12, 500), (512, 525), (512, 1000)):
            for band in range(3):
                self.assertAlmostEqual(self.at(own, x, y)[band], self.at(stock, x, y)[band], delta=2, msg=f"at {x}, {y}")

    def test_trim_meets_cloth_without_a_dark_line(self) -> None:
        # On the sample the pixels between dark cuff and light sleeve are a mix. Read as shading
        # they would draw a dark line along a white cuff on a white shirt.
        shirt = self.painter.paint(Design("plain", WHITE, WHITE, WHITE))
        for x in range(20, 40):
            self.assertGreater(min(self.at(shirt, x, 500)), 235, f"at {x}")

    def test_stripes_run_down_the_front_and_up_the_back(self) -> None:
        shirt = self.painter.paint(Design("stripes", RED, WHITE, BLACK))
        stripe = 1 / STRIPES
        for down in (0.5, -0.5):  # the front, and the back above the shoulder line
            self.assertEqual(self.at(shirt, *self.place(0, down)), WHITE, "the middle stripe")
            self.assertEqual(self.at(shirt, *self.place(stripe, down)), RED)
            self.assertEqual(self.at(shirt, *self.place(-stripe, down)), RED)
            self.assertEqual(self.at(shirt, *self.place(2 * stripe, down)), WHITE)
        self.assertEqual(self.at(shirt, 150, 500), RED, "the sleeves stay plain")
        self.assertEqual(self.at(shirt, 300, 150), RED, "and so do the side panels")

    def test_hoops_run_round_the_body_and_the_sleeves(self) -> None:
        shirt = self.painter.paint(Design("hoops", RED, WHITE, BLACK))
        hoop = 1 / HOOPS
        for way in (1, -1):
            self.assertEqual(self.at(shirt, *self.place(0.2, way * 0.5 * hoop)), RED, "the shoulders")
            self.assertEqual(self.at(shirt, *self.place(0.2, way * 1.5 * hoop)), WHITE)
            self.assertEqual(self.at(shirt, *self.place(0.2, way * 2.5 * hoop)), RED)
        g = self.painter.geometry
        ring = g.length / HOOPS * 1024
        middle = g.centre * 1024
        self.assertEqual(self.at(shirt, middle - 3.5 * ring, 500), WHITE, "a ring on the sleeve")
        self.assertEqual(self.at(shirt, middle - 4.5 * ring, 500), RED)
        self.assertEqual(self.at(shirt, middle + 3.5 * ring, 500), WHITE)
        plain_sleeves = self.painter.paint(Design("hoops", RED, WHITE, BLACK, sleeves="second"))
        self.assertEqual(self.at(plain_sleeves, middle - 4.5 * ring, 500), WHITE)

    def test_halves_and_the_other_way_round(self) -> None:
        shirt = self.painter.paint(Design("halves", RED, WHITE, BLACK))
        mirrored = self.painter.paint(Design("halves", RED, WHITE, BLACK, mirror=True))
        for down in (0.5, -0.5):
            self.assertEqual(self.at(shirt, *self.place(0.2, down)), WHITE)
            self.assertEqual(self.at(shirt, *self.place(-0.2, down)), RED)
            self.assertEqual(self.at(mirrored, *self.place(0.2, down)), RED)
            self.assertEqual(self.at(mirrored, *self.place(-0.2, down)), WHITE)

    def test_a_sash_comes_down_the_back_from_the_shoulder_it_went_up_to(self) -> None:
        shirt = self.painter.paint(Design("sash", WHITE, RED, BLACK))
        # Half way down, the sash is 0.30 - 0.70 / 2 = -0.05 widths from the middle.
        for down in (0.5, -0.5):
            self.assertEqual(self.at(shirt, *self.place(-0.05, down)), RED)
            self.assertEqual(self.at(shirt, *self.place(0.3, down)), WHITE)
            self.assertEqual(self.at(shirt, *self.place(-0.35, down)), WHITE)
        self.assertEqual(self.at(shirt, *self.place(0.27, 0.05)), RED, "at the shoulder")
        mirrored = self.painter.paint(Design("sash", WHITE, RED, BLACK, mirror=True))
        self.assertEqual(self.at(mirrored, *self.place(0.05, 0.5)), RED)
        self.assertEqual(self.at(mirrored, *self.place(-0.27, 0.05)), RED)

    def test_a_chevron_is_on_the_chest_only(self) -> None:
        shirt = self.painter.paint(Design("chevron", RED, GOLD, BLACK))
        self.assertEqual(self.at(shirt, *self.place(0, 0.5)), GOLD, "its point")
        self.assertEqual(self.at(shirt, *self.place(0, 0.3)), RED)
        self.assertEqual(self.at(shirt, *self.place(0.25, 0.345)), GOLD, "an arm, higher up")
        self.assertEqual(self.at(shirt, *self.place(-0.25, 0.345)), GOLD)
        self.assertEqual(self.at(shirt, *self.place(0, -0.5)), RED, "none on the back")

    def test_sleeves_and_side_panels_in_the_second_colour(self) -> None:
        shirt = self.painter.paint(Design("plain", RED, WHITE, BLACK, sleeves="second", panels="second"))
        self.assertEqual(self.at(shirt, 150, 500), WHITE)
        self.assertEqual(self.at(shirt, 870, 500), WHITE)
        self.assertEqual(self.at(shirt, 300, 150), WHITE)
        self.assertEqual(self.at(shirt, 726, 150), WHITE)
        self.assertEqual(self.at(shirt, 512, 800), RED)
        self.assertEqual(self.at(shirt, 12, 500), BLACK, "the cuffs stay trim")

    def test_a_parts_paint_runs_on_into_what_is_no_cloth(self) -> None:
        shirt = self.painter.paint(Design("plain", RED, WHITE, GOLD, sleeves="second"))
        # Just above the sleeve's upper seam there is no cloth; the sleeve's white still goes a little further.
        self.assertEqual(self.at(shirt, 200, 348), WHITE)
        self.assertEqual(self.at(shirt, 200, 330), RED)
        # And the strip's trim runs on to its left, where nothing is.
        self.assertEqual(self.at(shirt, 213, 150), GOLD)
        self.assertEqual(self.at(shirt, 200, 150), RED)

    def test_shares_say_how_much_of_the_texture_each_colour_takes(self) -> None:
        plain = self.painter.shares(Design("plain", RED, WHITE, BLACK))
        self.assertEqual(plain["second"], 0)
        self.assertAlmostEqual(sum(plain.values()), 1.0, places=6)
        self.assertGreater(plain["trim"], 0.03)
        self.assertGreater(plain["label"], 0.01)
        striped = self.painter.shares(Design("stripes", RED, WHITE, BLACK))
        self.assertGreater(striped["second"], 0.08)
        self.assertAlmostEqual(striped["trim"], plain["trim"], places=6)
        both = self.painter.shares(Design("stripes", RED, WHITE, BLACK, sleeves="second", panels="second"))
        self.assertGreater(both["second"], striped["second"] + 0.2)

    def test_a_smaller_picture_to_look_at(self) -> None:
        small = Painter(self.sample, size=256)
        shirt = small.paint(Design("stripes", RED, WHITE, BLACK))
        self.assertEqual(shirt.size, (256, 256))
        self.assertEqual(self.at(shirt, *self.place(0, 0.5)), WHITE)
        self.assertEqual(self.at(shirt, 150, 500), RED)

    def test_the_shirt_to_look_at_is_front_and_back(self) -> None:
        small = Painter(self.sample, size=256)
        views = shirt_views(small, small.paint(Design("chevron", RED, GOLD, BLACK)))
        self.assertEqual(views.mode, "RGBA")
        self.assertGreater(views.width, views.height * 2)
        front, back = views.crop((0, 0, views.width // 2, views.height)), views.crop((views.width // 2, 0, views.width, views.height))
        colours = lambda picture: {pixel[:3] for _, pixel in picture.getcolors(picture.width * picture.height) if pixel[3] == 255}  # noqa: E731
        self.assertIn(GOLD, colours(front))
        self.assertNotIn(GOLD, colours(back))
        self.assertEqual(views.getpixel((0, views.height - 1))[3], 0, "nothing around the shirt")

    def test_a_sample_that_is_not_square_or_not_plain_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            wide = made_up.write_sample(Path(tmp) / "wide", size=128)
            with wide.open("jersey", "color") as stock:
                stock.resize((256, 128)).save(wide.path("jersey", "color"))
            with self.assertRaisesRegex(KitError, "has to be square"):
                Painter(wide)
            busy = made_up.write_sample(Path(tmp) / "busy", size=512)
            noise = Image.effect_noise((1024, 1024), 80).convert("RGB")
            noise.save(busy.path("jersey", "color"))
            with self.assertRaisesRegex(KitError, "not plain"):
                Painter(busy)

    def test_a_painted_file_says_what_the_samples_files_say(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "deep" / "shirt.png"
            save_png(self.painter.paint(Design("plain", RED, WHITE, BLACK)), path)
            names = chunk_names(path)
            self.assertIn(b"sRGB", names)
            self.assertIn(b"gAMA", names)
            with Image.open(path) as written:
                self.assertEqual((written.mode, written.size), ("RGB", (1024, 1024)))
                self.assertAlmostEqual(written.info["gamma"], 0.45455, places=5)


class PatternTest(unittest.TestCase):
    GEOMETRY = Geometry(centre=0.5, shoulder=0.5, width=0.35, length=0.45)

    def test_a_plain_shirt_has_no_pattern(self) -> None:
        self.assertIsNone(body_mask("plain", self.GEOMETRY, 64))
        for pattern in PATTERNS:
            if pattern != "hoops":
                self.assertIsNone(sleeve_mask(pattern, self.GEOMETRY, 64), pattern)

    def test_every_pattern_is_a_mask_of_the_size_asked_for(self) -> None:
        for pattern in PATTERNS:
            if pattern == "plain":
                continue
            mask = body_mask(pattern, self.GEOMETRY, 128)
            assert mask is not None
            self.assertEqual((mask.mode, mask.size), ("L", (128, 128)), pattern)
            low, high = mask.getextrema()
            self.assertEqual((low, high), (0, 255), pattern)

    def test_stripes_are_as_wide_as_the_gaps_between_them(self) -> None:
        mask = body_mask("stripes", self.GEOMETRY, 700)
        assert mask is not None
        row = [mask.getpixel((x, 100)) for x in range(700)]
        covered = sum(1 for value in row if value > 127) / len(row)
        self.assertAlmostEqual(covered, 0.5, delta=0.04)

    def test_the_shirt_is_measured_off_the_region_map(self) -> None:
        maps = made_up.draw_maps(512)
        from compforge_kits.regions import build_regions

        g = measure(build_regions(maps["normal"], maps["taa"]))
        self.assertAlmostEqual(g.centre, 0.5, delta=0.01)
        self.assertAlmostEqual(g.shoulder, 505 / 1024, delta=0.01)
        self.assertAlmostEqual(g.width, 350 / 1024, delta=0.01)
        self.assertAlmostEqual(g.length, 450 / 1024, delta=0.01)


class DesignTest(unittest.TestCase):
    def test_a_design_is_read_from_what_kits_json_writes(self) -> None:
        design = design_from_json({"pattern": "sash", "colors": {"body": "#CC0000", "second": "#ffffff", "trim": "#111111"}, "sleeves": "second", "mirror": True, "shorts": "#ffffff"})
        self.assertEqual(design, Design("sash", RED, WHITE, BLACK, sleeves="second", panels="body", mirror=True))
        self.assertEqual(design_from_json(design_to_json(design)), design)

    def test_a_shirt_of_one_colour_needs_only_that_colour(self) -> None:
        self.assertEqual(design_from_json({"colors": {"body": "#cc0000"}}), Design("plain", RED, RED, RED))

    def test_what_is_wrong_is_said_in_a_sentence(self) -> None:
        cases = [
            ({"pattern": "tartan", "colors": {"body": "#cc0000"}}, "no pattern 'tartan'"),
            ({"pattern": "plain", "colors": {"body": "red"}}, "the body colour has to be a colour written as #rrggbb"),
            ({"pattern": "plain", "colors": {"body": "#cc0000", "trim": "#12"}}, "the trim colour"),
            ({"pattern": "plain"}, "names no colours"),
            ({"pattern": "plain", "colors": {"body": "#cc0000"}, "sleeves": "third"}, "sleeves are painted in the body colour or the second"),
            ({"pattern": "plain", "colors": {"body": "#cc0000"}, "mirror": "yes"}, "\"mirror\" is true or false"),
            ("stripes", "has no design"),
        ]
        for data, message in cases:
            with self.assertRaisesRegex(KitError, message):
                design_from_json(data, "Kit 3 (Al Ahly)")
        with self.assertRaisesRegex(KitError, r"^Kit 3 \(Al Ahly\)"):
            design_from_json({"pattern": "tartan", "colors": {"body": "#cc0000"}}, "Kit 3 (Al Ahly)")
        self.assertEqual(parse_color("#0a0B0c", "x"), (10, 11, 12))


if __name__ == "__main__":
    unittest.main()
