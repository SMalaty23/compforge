"""Sponsors' logos painted into the shirt: on their part, the right way round, and nowhere else."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

from compforge_kits.badge import pixels
from compforge_kits.design import Design
from compforge_kits.paint import Painter
from compforge_kits.regions import region_mask
from compforge_kits.sponsors import Sponsor

from . import made_up

RED, WHITE, BLACK, BLUE = (204, 0, 0), (250, 250, 250), (20, 20, 20), (30, 30, 200)


class SponsorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.painter = Painter(made_up.write_sample(Path(cls.tmp.name) / "kit", size=512))
        cls.design = Design("plain", RED, RED, BLACK)
        cls.plain = cls.painter.paint(cls.design)
        # White on top, blue below: which way up a logo is can be seen.
        cls.logo = made_up.logo_picture(200, 80, WHITE, BLUE)

    def changed(self, sponsors: list[Sponsor]) -> tuple[Image.Image, tuple[int, int, int, int]]:
        shirt = self.painter.paint(self.design, sponsors)
        moved = ImageChops.difference(shirt, self.plain).convert("L").point(lambda v: 255 if v > 24 else 0)
        box = moved.getbbox()
        assert box is not None, "the logo left no trace"
        return shirt, box

    def part(self, name: str) -> Image.Image:
        size = self.painter.size
        return region_mask(self.painter.regions, [name]).resize((size, size), Image.Resampling.NEAREST)

    def outside(self, shirt: Image.Image, name: str) -> int:
        """How many pixels changed outside a part, a seam's width of slack left aside."""
        moved = ImageChops.difference(shirt, self.plain).convert("L").point(lambda v: 255 if v > 24 else 0)
        grown = self.part(name).filter(ImageFilter.MaxFilter(5))
        return sum(1 for v in pixels(ImageChops.subtract(moved, grown)) if v)

    def test_on_the_front_upright_in_the_middle_and_where_it_is_told(self) -> None:
        shirt, box = self.changed([Sponsor(self.logo, "front", 0.5, 0.4)])
        size, geometry = self.painter.size, self.painter.geometry
        self.assertAlmostEqual((box[0] + box[2]) / 2 / size, geometry.centre, delta=0.01)
        self.assertAlmostEqual((box[1] + box[3]) / 2 / size, geometry.shoulder + 0.4 * geometry.length, delta=0.02)
        self.assertAlmostEqual((box[2] - box[0]) / size, 0.5 * geometry.width, delta=0.02)
        self.assertGreater(box[1], geometry.shoulder * size)
        # Upright: white above blue.
        middle = (box[0] + box[2]) // 2
        top, bottom = shirt.getpixel((middle, box[1] + 3)), shirt.getpixel((middle, box[3] - 4))
        self.assertGreater(top[1], 150)
        self.assertGreater(bottom[2], bottom[0])
        self.assertEqual(self.outside(shirt, "front"), 0)

    def test_on_the_back_above_the_shoulder_line_turned_half_round(self) -> None:
        shirt, box = self.changed([Sponsor(self.logo, "back", 0.45, 0.78)])
        self.assertLess(box[3], self.painter.geometry.shoulder * self.painter.size)
        middle = (box[0] + box[2]) // 2
        # Upside down on the texture: blue above white, so that it reads the right way seen from behind.
        top, bottom = shirt.getpixel((middle, box[1] + 3)), shirt.getpixel((middle, box[3] - 4))
        self.assertGreater(top[2], top[0])
        self.assertGreater(bottom[1], 150)
        self.assertEqual(self.outside(shirt, "back"), 0)

    def test_on_a_sleeve_its_top_to_the_shoulder(self) -> None:
        shirt, box = self.changed([Sponsor(self.logo, "sleeve_left", 0.6, 0.5)])
        line = self.painter.geometry.shoulder * self.painter.size
        self.assertLess(box[1], line)
        self.assertGreater(box[3], line)
        # A quarter round: the logo's top, white, is on the side of the armhole (the right of the left sleeve).
        middle = (box[1] + box[3]) // 2
        left, right = shirt.getpixel((box[0] + 3, middle)), shirt.getpixel((box[2] - 4, middle))
        self.assertGreater(right[1], 150)
        self.assertGreater(left[2], left[0])
        self.assertEqual(self.outside(shirt, "sleeve_left"), 0)
        shirt, box = self.changed([Sponsor(self.logo, "sleeve_right", 0.6, 0.5)])
        left, right = shirt.getpixel((box[0] + 3, middle)), shirt.getpixel((box[2] - 4, middle))
        self.assertGreater(left[1], 150)
        self.assertGreater(right[2], right[0])

    def test_a_logo_too_large_for_its_part_is_cut_to_it(self) -> None:
        shirt, _ = self.changed([Sponsor(self.logo, "front", 1.0, 0.0)])
        self.assertEqual(self.outside(shirt, "front"), 0)

    def test_a_logo_in_one_colour_keeps_its_shape(self) -> None:
        shirt, box = self.changed([Sponsor(self.logo, "front", 0.5, 0.4, color=(255, 215, 0))])
        middle = (box[0] + box[2]) // 2
        for y in (box[1] + 3, box[3] - 4):
            r, g, b = shirt.getpixel((middle, y))
            self.assertGreater(r, 200)
            self.assertLess(b, 60)

    def test_no_sponsor_is_the_shirt_as_before(self) -> None:
        self.assertEqual(self.painter.paint(self.design, []).tobytes(), self.plain.tobytes())


if __name__ == "__main__":
    unittest.main()
