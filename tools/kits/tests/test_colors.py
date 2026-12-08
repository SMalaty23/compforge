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
from compforge_kits.design import parse_color
from compforge_kits.sample import KitError

RED, WHITE, NAVY = (200, 16, 47), (255, 255, 255), (20, 30, 90)


def near(a: tuple[int, ...], b: tuple[int, ...], by: float = 8) -> bool:
    """A colour read off a picture is close to what it is, not exact: shade and edges mix in."""
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5 < by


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
        self.assertTrue(near(found[0].color, RED), found)
        self.assertFalse(found[0].background)
        # White is the stripes and the ground: it is offered, last, marked as maybe the background.
        self.assertTrue(near(found[-1].color, WHITE) and found[-1].background, found)
        # The collar is small, and its colour is read close to what it is.
        self.assertTrue(any(near(c.color, NAVY, 30) for c in found), found)
        self.assertAlmostEqual(sum(c.share for c in found), 1.0, delta=0.03)

    def test_the_edge_between_two_colours_is_not_a_colour_of_its_own(self) -> None:
        # Anti-aliased: the edges of the stripes are mixes of red and white, which are left out.
        smooth = photo((0, 0, 0, 0)).resize((150, 150), Image.Resampling.LANCZOS)
        found = main_colors(smooth)
        for c in found:
            self.assertTrue(any(near(c.color, known, 40) for known in (RED, WHITE, NAVY)), found)

    def test_a_cut_out_picture_has_no_background(self) -> None:
        found = main_colors(photo((0, 0, 0, 0)))
        self.assertTrue(near(found[0].color, RED) and near(found[1].color, WHITE), found)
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
            self.assertTrue(near(parse_color(answer["colors"][0]["color"], "it"), RED), answer)
            self.assertTrue(answer["colors"][-1]["background"])
            self.assertNotIn("background", answer["colors"][0])
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
                self.assertEqual(main(["colors", str(Path(tmp) / "gone.png")]), 1)
            self.assertIn("cannot be read as a picture", err.getvalue())


if __name__ == "__main__":
    unittest.main()
