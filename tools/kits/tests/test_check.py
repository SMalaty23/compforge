"""Whether the kit maker takes a picture as a piece of the kit library (kits.py check): what the Kits
screen asks before a picture it is given goes into the library. A crest or a maker's logo is refused as
painting a kit with it would refuse it. The pictures are made up (made_up.py)."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any

from PIL import Image, features

from compforge_kits.cli import main

from . import made_up


class CheckTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def check(self, kind: str, picture: Path) -> tuple[int, dict[str, Any] | None, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["check", kind, str(picture)])
        return code, json.loads(out.getvalue()) if code == 0 else None, err.getvalue()

    def save(self, image: Image.Image, name: str) -> Path:
        path = self.dir / name
        image.save(path)
        return path

    def test_a_crest_or_a_logo_on_a_see_through_ground_is_taken(self) -> None:
        crest = self.save(made_up.crest_picture(), "crest.png")
        for kind in ("crest", "maker"):
            self.assertEqual(self.check(kind, crest), (0, {"format": "PNG", "width": 120, "height": 120, "warnings": []}, ""))

    def test_a_rim_cut_out_of_a_background_is_said_and_not_refused(self) -> None:
        code, answer, _ = self.check("crest", self.save(made_up.crest_picture(rim=(0, 0, 0)), "crest.png"))
        self.assertEqual(code, 0)
        assert answer is not None
        self.assertEqual(len(answer["warnings"]), 1)
        self.assertIn("The crest: its edge is a dark rim", answer["warnings"][0])

    def test_a_crest_that_is_solid_empty_or_too_small_is_refused_as_painting_would(self) -> None:
        solid = self.save(Image.new("RGB", (200, 200), (200, 0, 0)), "solid.png")
        empty = self.save(Image.new("RGBA", (200, 200), (0, 0, 0, 0)), "empty.png")
        small = self.save(made_up.crest_picture(40), "small.png")
        for picture, said in ((solid, "has no see-through background"), (empty, "see-through everywhere"), (small, "pixels without its see-through edge")):
            code, answer, err = self.check("crest", picture)
            self.assertEqual((code, answer), (1, None), picture.name)
            self.assertTrue(err.startswith("kits: The crest "), err)
            self.assertIn(said, err)
        code, _, err = self.check("maker", solid)
        self.assertEqual(code, 1)
        self.assertIn("The maker's logo has no see-through background", err)

    def test_a_crest_or_a_logo_is_a_png(self) -> None:
        jpeg = self.save(Image.new("RGB", (200, 200), (200, 0, 0)), "crest.jpg")
        for kind in ("crest", "maker", "sponsor"):
            code, _, err = self.check(kind, jpeg)
            self.assertEqual(code, 1)
            self.assertIn("is a JPEG file; the kit library takes it as PNG.", err)

    def test_a_picture_of_a_real_kit_is_a_png_a_jpeg_or_a_webp(self) -> None:
        shirt = Image.new("RGB", (300, 400), (200, 0, 0))
        names = ["home.png", "home.jpg"] + (["home.webp"] if features.check("webp") else [])
        for name in names:
            code, answer, err = self.check("reference", self.save(shirt, name))
            self.assertEqual((code, err), (0, ""), name)
            assert answer is not None
            self.assertEqual((answer["width"], answer["height"], answer["warnings"]), (300, 400, []))
        code, _, err = self.check("reference", self.save(shirt, "home.gif"))
        self.assertEqual(code, 1)
        self.assertIn("The picture of the kit is a GIF file; the kit library takes it as PNG, JPEG, WebP.", err)

    def test_a_sponsor_without_a_see_through_ground_is_taken_and_said(self) -> None:
        code, answer, _ = self.check("sponsor", self.save(made_up.logo_picture(), "logo.png"))
        self.assertEqual((code, answer), (0, {"format": "PNG", "width": 160, "height": 60, "warnings": []}))
        code, answer, _ = self.check("sponsor", self.save(Image.new("RGB", (160, 60), (255, 255, 255)), "box.png"))
        self.assertEqual(code, 0)
        assert answer is not None
        self.assertEqual(answer["warnings"], ["The sponsor's logo has no see-through background, so it is painted as a box with its background in it. A PNG with a transparent background shows the logo alone."])
        code, _, err = self.check("sponsor", self.save(Image.new("RGBA", (160, 60), (0, 0, 0, 0)), "nothing.png"))
        self.assertEqual(code, 1)
        self.assertIn("see-through everywhere", err)

    def test_a_file_that_is_no_picture_is_refused(self) -> None:
        text = self.dir / "home.png"
        text.write_text("not a picture", encoding="utf-8")
        code, _, err = self.check("reference", text)
        self.assertEqual(code, 1)
        self.assertIn("kits: The picture of the kit", err)
        self.assertIn("cannot be read as a picture", err)


if __name__ == "__main__":
    unittest.main()
