"""What a picture is, read from its bytes. Every picture is made up by the test (pictures.py)."""

from __future__ import annotations

import unittest

from compforge_scraper.picture import MIN_EDGE, PictureError, PictureFacts, inspect

from .pictures import badge, jpeg, png


class PngTest(unittest.TestCase):
    def test_a_crest_on_a_see_through_ground(self) -> None:
        facts = inspect(badge(120, 150, box=(20, 30, 100, 140)))
        self.assertEqual(facts, PictureFacts("png", 120, 150, True, (80, 110)))
        self.assertIsNone(facts.refusal())

    def test_a_crest_on_a_solid_ground_is_one_the_kit_maker_refuses(self) -> None:
        facts = inspect(badge(solid_ground=True))
        self.assertEqual((facts.see_through, facts.visible), (False, (120, 150)))
        self.assertIn("no see-through background (every pixel of it is solid)", facts.refusal() or "")

    def test_nothing_visible_and_too_small(self) -> None:
        empty = inspect(png(40, 40, lambda x, y: (0, 0, 0, 0)))
        self.assertEqual((empty.see_through, empty.visible), (True, None))
        self.assertIn("see-through everywhere", empty.refusal() or "")
        small = inspect(badge(100, 100, box=(10, 10, 10 + MIN_EDGE - 1, 40)))
        self.assertEqual(small.visible, (MIN_EDGE - 1, 30))
        self.assertIn(f"{MIN_EDGE} or more", small.refusal() or "")
        # Half see-through counts as visible, and as see-through.
        faint = inspect(png(70, 70, lambda x, y: (10, 10, 10, 128)))
        self.assertEqual((faint.see_through, faint.visible, faint.refusal()), (True, (70, 70), None))

    def test_every_filter_and_interlacing_read_the_same(self) -> None:
        def pixel(x: int, y: int) -> tuple[int, ...]:
            # Colours that change from pixel to pixel, and a see-through frame of uneven width.
            alpha = 0 if x < 3 or y < 5 or x > 33 or y > 28 else (x * 7 + y * 13) % 200 + 55
            return ((x * 31) % 256, (y * 17) % 256, (x * y) % 256, alpha)

        plain = inspect(png(37, 31, pixel))
        self.assertEqual(plain, PictureFacts("png", 37, 31, True, (31, 24)))
        for filters in ((1,), (2,), (3,), (4,), (0, 1, 2, 3, 4)):
            for interlace in (False, True):
                with self.subTest(filters=filters, interlace=interlace):
                    self.assertEqual(inspect(png(37, 31, pixel, filters=filters, interlace=interlace)), plain)

    def test_every_colour_type(self) -> None:
        def ring(x: int, y: int) -> bool:
            return 8 <= x < 72 and 4 <= y < 70

        # Grey and alpha, 8 and 16 bits.
        for depth, full in ((8, 255), (16, 65535)):
            facts = inspect(png(80, 80, lambda x, y: (90, full if ring(x, y) else 0), color=4, depth=depth))
            self.assertEqual((facts.see_through, facts.visible), (True, (64, 66)), depth)
        # RGBA, 16 bits.
        self.assertEqual(inspect(png(80, 80, lambda x, y: (1, 2, 3, 65535 if ring(x, y) else 0), color=6, depth=16)).visible, (64, 66))
        # A palette with see-through entries, 8 and 4 bits a pixel, interlaced or not.
        palette = [(255, 255, 255), (200, 0, 0), (0, 0, 200)]
        for depth in (8, 4, 2, 1):
            for interlace in (False, True):
                facts = inspect(png(80, 80, lambda x, y: (1 if ring(x, y) else 0,), color=3, depth=depth, palette=palette, trns=b"\x00", interlace=interlace))
                self.assertEqual((facts.see_through, facts.visible), (True, (64, 66)), (depth, interlace))
        # A palette whose see-through entry is not used: solid.
        unused = inspect(png(80, 80, lambda x, y: (1,), color=3, palette=palette, trns=b"\x00"))
        self.assertFalse(unused.see_through)
        # Grey and RGB with one see-through colour, and without one.
        grey = inspect(png(80, 80, lambda x, y: (40000 if ring(x, y) else 7,), color=0, depth=16, trns=b"\x00\x07"))
        self.assertEqual((grey.see_through, grey.visible), (True, (64, 66)))
        rgb = inspect(png(80, 80, lambda x, y: (9, 9, 9) if not ring(x, y) else (1, 2, 3), color=2, trns=b"\x00\x09\x00\x09\x00\x09"))
        self.assertEqual((rgb.see_through, rgb.visible), (True, (64, 66)))
        self.assertFalse(inspect(png(80, 80, lambda x, y: (9, 9, 9), color=2)).see_through)

    def test_a_broken_png_is_said_to_be_one(self) -> None:
        whole = badge()
        with self.assertRaisesRegex(PictureError, "cut off"):
            inspect(whole[: len(whole) // 2])
        with self.assertRaisesRegex(PictureError, "damaged"):
            inspect(badge(damage=True))


class OtherPicturesTest(unittest.TestCase):
    def test_a_jpeg_has_its_size_and_nothing_see_through(self) -> None:
        facts = inspect(jpeg(320, 300))
        self.assertEqual(facts, PictureFacts("jpeg", 320, 300, False, (320, 300)))
        self.assertIn("a JPEG", facts.refusal() or "")

    def test_what_is_not_a_picture(self) -> None:
        for data, said in (
            (b"<!DOCTYPE html><html><body>Not found</body></html>", "web page"),
            (b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>', "SVG"),
            (b"GIF89a", "neither a PNG nor a JPEG"),
        ):
            with self.assertRaisesRegex(PictureError, said):
                inspect(data)


if __name__ == "__main__":
    unittest.main()
