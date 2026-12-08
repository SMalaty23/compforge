"""The main colours of a picture of a real kit: what the app offers, so that no colour is made up."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

from compforge_kits.cli import main
from compforge_kits.colors import main_colors
from compforge_kits.sample import KitError

RED, WHITE, NAVY = (200, 16, 47), (255, 255, 255), (20, 30, 90)


def photo(ground: tuple[int, int, int, int] = (*WHITE, 255)) -> Image.Image:
    """A made-up picture of a kit: a red shirt with white stripes and a navy collar, on a ground."""
    image = Image.new("RGBA", (300, 300), ground)
    draw = ImageDraw.Draw(image)
    draw.rectangle((60, 50, 239, 279), fill=(*RED, 255))
    for x in (90, 150, 210):
        draw.rectangle((x, 50, x + 14, 279), fill=(*WHITE, 255))
    draw.rectangle((120, 40, 179, 60), fill=(*NAVY, 255))
    return image


class ColorsTest(unittest.TestCase):
    def test_a_photo_gives_its_colours_and_marks_its_background(self) -> None:
        found = main_colors(photo())
        self.assertEqual(found[0].color, RED)
        self.assertFalse(found[0].background)
        # White is the stripes and the ground: it is offered, last, marked as maybe the background.
        self.assertEqual((found[-1].color, found[-1].background), (WHITE, True))
        # The collar is small, and its colour is read close to what it is (a few of its pixels are its edge, mixed).
        self.assertTrue(any(sum((x - y) ** 2 for x, y in zip(c.color, NAVY)) ** 0.5 < 30 for c in found), [c.color for c in found])
        self.assertAlmostEqual(sum(c.share for c in found), 1.0, delta=0.03)

    def test_a_cut_out_picture_has_no_background(self) -> None:
        found = main_colors(photo((0, 0, 0, 0)))
        self.assertEqual([c.color for c in found][:2], [RED, WHITE])
        self.assertFalse(any(c.background for c in found))
        # Its shares are of the shirt alone.
        self.assertGreater(found[0].share, 0.6)

    def test_nothing_to_read(self) -> None:
        with self.assertRaisesRegex(KitError, "see-through everywhere"):
            main_colors(Image.new("RGBA", (40, 40), (0, 0, 0, 0)))

    def test_the_command_prints_them_as_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "home.png"
            photo().convert("RGB").save(path)
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = main(["colors", str(path), "--count", "4"])
            self.assertEqual((code, err.getvalue()), (0, ""))
            answer = json.loads(out.getvalue())
            self.assertEqual(answer["colors"][0]["color"], "#c8102f")
            self.assertEqual(answer["colors"][-1], {**answer["colors"][-1], "color": "#ffffff", "background": True})
            self.assertNotIn("background", answer["colors"][0])
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
                self.assertEqual(main(["colors", str(Path(tmp) / "gone.png")]), 1)
            self.assertIn("cannot be read as a picture", err.getvalue())


if __name__ == "__main__":
    unittest.main()
