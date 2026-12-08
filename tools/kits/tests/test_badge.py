"""Crest and maker's logo made from a picture, the way the sample's own files are (KITS.md)."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from PIL import Image

from compforge_kits.badge import GREEN_TILT, MIN_EDGE, RED_TILT, make_badge, pixels
from compforge_kits.library import is_library_path, library_file, open_picture
from compforge_kits.sample import KitError

from . import made_up


class BadgeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.sample = made_up.write_sample(Path(cls.tmp.name) / "kit", size=256)
        cls.crest = make_badge(made_up.crest_picture(), cls.sample, "crest", "the crest")

    def test_the_maps_are_as_large_as_the_samples_and_in_its_modes(self) -> None:
        edge = made_up.BADGE_EDGE
        self.assertEqual((self.crest.color.mode, self.crest.color.size), ("RGBA", (edge, edge)))
        self.assertEqual((self.crest.normal.mode, self.crest.normal.size), ("RGBA", (edge, edge)))
        self.assertEqual(self.crest.warnings, ())

    def test_the_picture_fills_the_square_up_to_the_margin_in_the_middle(self) -> None:
        box = self.crest.color.getchannel("A").getbbox()
        assert box is not None
        margin = round(made_up.BADGE_EDGE * 12 / 256)
        # The shield is taller than wide: it reaches the margin at top and bottom and sits in the middle.
        self.assertEqual((box[1], box[3]), (margin, made_up.BADGE_EDGE - margin))
        self.assertAlmostEqual((box[0] + box[2]) / 2, made_up.BADGE_EDGE / 2, delta=1)
        self.assertEqual(self.crest.color.getpixel((made_up.BADGE_EDGE // 2, made_up.BADGE_EDGE // 4))[:3], made_up.SHIELD)

    def test_under_the_see_through_pixels_is_the_colour_of_the_nearest_badge_pixel(self) -> None:
        corner = self.crest.color.getpixel((0, 0))
        self.assertEqual(corner[3], 0)
        self.assertEqual(corner[:3], made_up.SHIELD)
        # Beside the white band, out to the edge of the square, the ground is white.
        middle = made_up.BADGE_EDGE // 2
        self.assertEqual(self.crest.color.getpixel((0, middle))[:3], made_up.BAND)
        # Nothing of the picture's black ground is left.
        self.assertNotIn((0, 0, 0), {p[:3] for p in pixels(self.crest.color)})

    def test_the_relief_is_flat_and_tilts_along_the_edge_as_the_samples_does(self) -> None:
        normal, alpha = self.crest.normal, self.crest.color.getchannel("A")
        self.assertEqual({p[2:] for p in pixels(normal)}, {(0, 255)})
        flat = made_up.BADGE_MAPS_OF["crest"][1][:2]
        self.assertEqual(normal.getpixel((0, 0))[:2], flat)
        self.assertEqual(normal.getpixel((made_up.BADGE_EDGE // 2, made_up.BADGE_EDGE // 4))[:2], flat)
        box = alpha.getbbox()
        assert box is not None
        middle = (box[1] + box[3]) // 2
        # Left edge: the badge gets more solid to the right, so red falls; right edge: it rises.
        left, right = normal.getpixel((box[0], middle)), normal.getpixel((box[2] - 1, middle))
        self.assertLess(left[0], flat[0])
        self.assertGreater(right[0], flat[0])
        self.assertGreaterEqual(flat[0] - left[0], RED_TILT // 2)
        # Top edge: it gets more solid downward, so green rises.
        top = normal.getpixel(((box[0] + box[2]) // 2, box[1]))
        self.assertGreater(top[1], flat[1])
        self.assertLessEqual(top[1] - flat[1], GREEN_TILT)
        # Only the pixels next to the edge tilt.
        tilted = sum(1 for p in pixels(normal) if p[:2] != flat)
        self.assertLess(tilted, 4 * (box[2] - box[0] + box[3] - box[1]) * 2)

    def test_a_logo_takes_the_samples_flat_relief_and_can_be_one_colour(self) -> None:
        logo = make_badge(made_up.logo_picture(), self.sample, "brand_jersey", "the logo", color=(255, 255, 255))
        self.assertEqual(logo.normal.getpixel((0, 0))[:2], made_up.BADGE_MAPS_OF["brand_jersey"][1][:2])
        self.assertEqual({p[:3] for p in pixels(logo.color)}, {(255, 255, 255)})
        self.assertGreater(logo.color.getchannel("A").getextrema()[1], 0)
        own = make_badge(made_up.logo_picture(), self.sample, "brand_jersey", "the logo")
        self.assertIn(made_up.INK, {p[:3] for p in pixels(own.color)})

    def test_what_cannot_be_a_badge_is_refused_with_a_sentence(self) -> None:
        cases = [
            (Image.new("RGB", (100, 100), (200, 0, 0)), "has no see-through background"),
            (Image.new("RGBA", (100, 100), (200, 0, 0, 255)), "has no see-through background"),
            (Image.new("RGBA", (100, 100), (200, 0, 0, 0)), "is see-through everywhere"),
            (made_up.crest_picture(40), f"is only 24x32 pixels without its see-through edge. It needs {MIN_EDGE} or more"),
        ]
        for picture, message in cases:
            with self.assertRaisesRegex(KitError, f"^the crest {message}"):
                make_badge(picture, self.sample, "crest", "the crest")

    def test_a_rim_the_rest_of_the_badge_does_not_have_is_pointed_out(self) -> None:
        light = make_badge(made_up.crest_picture(rim=(255, 255, 255)), self.sample, "crest", "the crest of Club 20000")
        self.assertEqual(len(light.warnings), 1)
        self.assertRegex(light.warnings[0], r"^the crest of Club 20000: its edge is a light rim .* cut out of a white background")
        dark = make_badge(made_up.crest_picture(rim=(0, 0, 0)), self.sample, "crest", "the crest")
        self.assertRegex(dark.warnings[0], "dark rim .* black background")


class LibraryTest(unittest.TestCase):
    def test_places_are_written_as_the_engine_writes_them(self) -> None:
        self.assertTrue(is_library_path("clubs/20000 Al Ahly/home.webp", "reference"))
        self.assertTrue(is_library_path("clubs/20000 Al Ahly/crest.png", "crest"))
        self.assertTrue(is_library_path("makers/Puma.png", "maker"))
        self.assertTrue(is_library_path("sponsors/WE.png", "sponsor"))
        for bad in ("clubs/20000 Al Ahly/crest.jpg", "clubs/crest.png", "clubs/../x/crest.png", "clubs/a:b/crest.png", "clubs/a./crest.png", "clubs/a/.png", "makers/crest.png"):
            self.assertFalse(is_library_path(bad, "crest"), bad)
        self.assertFalse(is_library_path(7, "maker"))

    def test_a_file_is_found_in_the_library_or_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            library = made_up.write_library(Path(tmp) / "library")
            path = library_file(library, "makers/Maker.png", "maker", "the maker's logo")
            self.assertEqual(path, library / "makers" / "Maker.png")
            self.assertEqual(open_picture(path, "the maker's logo").mode, "RGBA")
            with self.assertRaisesRegex(KitError, "the maker's logo is not in the kit library: there is no .*Adidas.png"):
                library_file(library, "makers/Adidas.png", "maker", "the maker's logo")
            with self.assertRaisesRegex(KitError, "is not a place in the kit library; write it as makers/<a png>"):
                library_file(library, "Maker.png", "maker", "the maker's logo")
            (library / "makers" / "Broken.png").write_bytes(b"not a picture")
            with self.assertRaisesRegex(KitError, "cannot be read as a picture"):
                open_picture(library / "makers" / "Broken.png", "the maker's logo")


if __name__ == "__main__":
    unittest.main()
