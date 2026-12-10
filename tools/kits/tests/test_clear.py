"""A crest's plain background made see-through (kits.py clear; Samer, 9 Dec 2026: "Clear the background"):
what the Kits screen puts into the kit library when a crest from Wikipedia has no see-through background.
The pictures are drawn here: a badge on a plain ground, as a PNG and as a JPEG."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from compforge_kits.badge import badge_check
from compforge_kits.clear import BACKGROUND_NEAR, INSIDE_PATCH, PLAIN_EDGE, clear_background, has_see_through, inside_warning
from compforge_kits.cli import main
from compforge_kits.sample import KitError

RED = (200, 16, 32)
WHITE = (255, 255, 255)


def badge_on(ground: tuple[int, int, int], size: int = 200) -> Image.Image:
    """A red disc with a white dot in its middle, drawn smooth, on a solid ground: the dot is enclosed by the disc."""
    big = Image.new("RGB", (size * 4, size * 4), ground)
    draw = ImageDraw.Draw(big)
    draw.ellipse((size * 0.6, size * 0.6, size * 3.4, size * 3.4), fill=RED)
    draw.ellipse((size * 1.8, size * 1.8, size * 2.2, size * 2.2), fill=WHITE)
    return big.resize((size, size), Image.Resampling.LANCZOS)


class ClearTest(unittest.TestCase):
    def test_the_white_around_a_badge_goes_and_the_badge_stays(self) -> None:
        picture = badge_on(WHITE)
        self.assertFalse(has_see_through(picture))
        cleared = clear_background(picture, "The crest")
        image = cleared.image
        self.assertEqual(cleared.color, WHITE)
        self.assertEqual(image.size, (200, 200))
        # The corners are see-through; the disc is red and solid; the white dot inside it stays, as the disc encloses it.
        self.assertEqual(image.getpixel((0, 0))[3], 0)
        self.assertEqual(image.getpixel((199, 199))[3], 0)
        self.assertEqual(image.getpixel((60, 100)), (*RED, 255))
        self.assertEqual(image.getpixel((100, 100)), (*WHITE, 255))
        # About the part of the square outside the disc (pi * 0.7^2 of it is the disc).
        self.assertAlmostEqual(cleared.share, 1 - 3.1416 * 0.35**2, delta=0.02)
        # The smooth edge is unblended from the white: partly see-through and red, never a light rim.
        edge = [image.getpixel((x, 100)) for x in range(25, 35)]
        partly = [p for p in edge if 0 < p[3] < 255]
        self.assertTrue(partly, edge)
        for r, g, b, _a in partly:
            self.assertLess(g, 80)
            self.assertLess(b, 90)
        # The kit maker takes it as a crest now, with nothing to say about it.
        self.assertIsNone(badge_check(image, "The crest"))

    def test_a_jpeg_photo_on_white_is_cleared_too(self) -> None:
        data = io.BytesIO()
        badge_on(WHITE).save(data, "JPEG", quality=85)
        photo = Image.open(io.BytesIO(data.getvalue()))
        cleared = clear_background(photo, "The crest")
        self.assertEqual(cleared.image.getpixel((0, 0))[3], 0)
        self.assertEqual(cleared.image.getpixel((60, 100))[3], 255)
        self.assertIsNone(badge_check(cleared.image, "The crest"))

    def test_only_a_white_ground_is_cleared_not_a_colour_or_a_mixed_edge(self) -> None:
        # A light grey ground is white enough; a coloured one is the badge's own (Switzerland's red shield fills its picture).
        grey = clear_background(badge_on((236, 236, 240)), "The crest")
        self.assertEqual(grey.image.getpixel((0, 0))[3], 0)
        with self.assertRaises(KitError) as said:
            clear_background(badge_on((0, 60, 160)), "The crest")
        self.assertIn("the colour around it is #003ca0, not white", str(said.exception))
        # Half the edge blue and half white is no plain ground: refused, with how much of it is one colour.
        half = badge_on(WHITE)
        ImageDraw.Draw(half).rectangle((0, 0, 99, 199), fill=(0, 60, 160))
        with self.assertRaises(KitError) as said:
            clear_background(half, "The crest")
        self.assertIn("its background is not one plain colour", str(said.exception))
        self.assertIn(f"(it takes {round(PLAIN_EDGE * 100)}%)", str(said.exception))
        # A pixel a little off the ground's colour is ground (BACKGROUND_NEAR); a badge colour is not.
        self.assertGreater(BACKGROUND_NEAR, 0)

    def test_nothing_to_clear_and_nothing_left_are_refused(self) -> None:
        see_through = Image.new("RGBA", (100, 100), (0, 0, 0, 0))
        ImageDraw.Draw(see_through).ellipse((10, 10, 90, 90), fill=(*RED, 255))
        with self.assertRaises(KitError) as said:
            clear_background(see_through, "The crest")
        self.assertIn("has a see-through background already", str(said.exception))
        with self.assertRaises(KitError) as said:
            clear_background(Image.new("RGB", (100, 100), WHITE), "The crest")
        self.assertIn("nothing would be left of it", str(said.exception))

    def test_white_inside_a_badge_that_a_gap_lets_the_clearing_into_is_said(self) -> None:
        # A thick red ring with a narrow gap: the white inside it is joined to the white around it, so it goes too (Macau's ball).
        size = 200
        big = Image.new("RGB", (size * 4, size * 4), WHITE)
        draw = ImageDraw.Draw(big)
        draw.ellipse((size * 0.6, size * 0.6, size * 3.4, size * 3.4), outline=RED, width=size // 5)
        draw.rectangle((size * 2 - 4, size * 0.5, size * 2 + 4, size * 1.5), fill=WHITE)
        leaky = clear_background(big.resize((size, size), Image.Resampling.LANCZOS), "The crest")
        self.assertEqual(leaky.image.getpixel((100, 100))[3], 0)
        self.assertGreater(leaky.inside, INSIDE_PATCH)
        warning = inside_warning(leaky, "The crest")
        assert warning is not None
        self.assertIn("The crest: some white inside it went see-through too", warning)
        self.assertIn("a gap in its outline joins it to the white around it", warning)
        # A white the badge encloses whole stays, and nothing is said.
        closed = clear_background(badge_on(WHITE), "The crest")
        self.assertLess(closed.inside, INSIDE_PATCH)
        self.assertIsNone(inside_warning(closed, "The crest"))

    def test_a_large_picture_is_brought_down_first(self) -> None:
        cleared = clear_background(badge_on(WHITE, 1500), "The crest")
        self.assertEqual(max(cleared.image.size), 1024)


class ClearCommandTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def clear(self, picture: Path, out: Path) -> tuple[int, dict[str, Any] | None, str]:
        said, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(err):
            code = main(["clear", str(picture), str(out)])
        return code, json.loads(said.getvalue()) if code == 0 else None, err.getvalue()

    def test_it_writes_the_crest_with_its_ground_cleared_and_says_how(self) -> None:
        picture = self.dir / "badge.png"
        badge_on(WHITE).save(picture)
        out = self.dir / "crest.png"
        code, answer, err = self.clear(picture, out)
        self.assertEqual((code, err), (0, ""))
        assert answer is not None
        self.assertEqual((answer["color"], answer["width"], answer["height"], answer["warnings"]), ("#ffffff", 200, 200, []))
        self.assertGreater(answer["share"], 0.5)
        with Image.open(out) as written:
            self.assertEqual((written.format, written.mode), ("PNG", "RGBA"))
            self.assertEqual(written.getpixel((0, 0))[3], 0)
        self.assertFalse(any(p.name.endswith(".part") for p in self.dir.iterdir()))

    def test_a_crest_it_cannot_clear_is_refused_and_nothing_is_written(self) -> None:
        mixed = badge_on(WHITE)
        ImageDraw.Draw(mixed).rectangle((0, 0, 99, 199), fill=(0, 60, 160))
        picture = self.dir / "mixed.png"
        mixed.save(picture)
        out = self.dir / "crest.png"
        code, answer, err = self.clear(picture, out)
        self.assertEqual((code, answer), (1, None))
        self.assertTrue(err.startswith("kits: The crest has no see-through background, and its background is not one plain colour"), err)
        self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
