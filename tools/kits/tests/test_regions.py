"""The region map: where the parts of the shirt lie in a kit's texture, and the sample set it is read from."""

from __future__ import annotations

import contextlib
import dataclasses
import io
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from compforge_kits.check import LEGEND, render_check
from compforge_kits.cli import default_sample, main
from compforge_kits.regions import CLASSES, REGION_COLORS, REGION_ID, REGIONS, SAMPLE_LAYOUT, Layout, bounds, build_regions, classify, region_mask, seam_mask, shares
from compforge_kits.sample import KIT_FILES, KitError, KitRef, file_name, find_sample

from . import made_up

SIZE = 512


def part_at(regions: Image.Image, x: int, y: int) -> str:
    """The part at a place written as on a map 1024 pixels wide."""
    scale = regions.size[0] / 1024
    return REGIONS[regions.getpixel((int(x * scale), int(y * scale)))]


class RegionMapTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.maps = made_up.draw_maps(SIZE)
        cls.regions = build_regions(cls.maps["normal"], cls.maps["taa"])

    def test_every_part_is_where_it_was_drawn(self) -> None:
        drawn = {
            "front": [(512, 800), (400, 580), (350, 900)],
            "back": [(512, 256), (400, 450), (512, 467)],  # the last is the half moon behind the neck
            "sleeve_left": [(100, 500), (300, 640)],
            "sleeve_right": [(900, 500), (726, 640)],
            "panel_left": [(300, 100), (260, 300)],
            "panel_right": [(726, 100), (766, 300)],
            "hem": [(512, 963), (322, 968), (702, 968), (512, 55)],
            "cuffs": [(10, 500), (1010, 500)],
            "collar": [(512, 520)],
            "strips": [(232, 100), (794, 100)],
            "label": [(512, 1000)],
            "patches": [(80, 100), (930, 100), (100, 760)],
            "outside": [(850, 900), (200, 950), (196, 100), (512, 20)],
        }
        for name, places in drawn.items():
            for x, y in places:
                self.assertEqual(part_at(self.regions, x, y), name, f"at {x}, {y}")

    def test_it_is_a_palette_picture_as_large_as_taa(self) -> None:
        self.assertEqual(self.regions.mode, "P")
        self.assertEqual(self.regions.size, self.maps["taa"].size)
        # A part's colour is only for looking at: the number is what is stored.
        self.assertEqual(self.regions.convert("RGB").getpixel((SIZE // 2, int(SIZE * 0.78))), REGION_COLORS[REGION_ID["front"]])

    def test_the_two_sides_are_alike(self) -> None:
        part = shares(self.regions)
        self.assertAlmostEqual(part["sleeve_left"], part["sleeve_right"], delta=part["sleeve_left"] * 0.03)
        self.assertAlmostEqual(part["panel_left"], part["panel_right"], delta=part["panel_left"] * 0.03)
        self.assertAlmostEqual(sum(part.values()), 1.0, places=9)
        for name in REGIONS:
            self.assertGreater(part[name], 0, name)

    def test_a_seam_goes_to_the_cloth_beside_it(self) -> None:
        self.assertIn(part_at(self.regions, 400, 505), ("front", "back"))  # the shoulder
        self.assertEqual(part_at(self.regions, 29, 500), "sleeve_left")  # between sleeve and cuff
        self.assertIn(part_at(self.regions, 378, 500), ("sleeve_left", "front", "back"))  # the armhole
        # No seam is left over as a line of "outside" inside the shirt.
        column = [part_at(self.regions, x, 500) for x in range(30, 440, 2)]
        self.assertNotIn("outside", column)

    def test_what_taa_names_is_taken_as_it_is(self) -> None:
        classes = classify(self.maps["taa"], SAMPLE_LAYOUT)
        counts = classes.histogram()
        part = shares(self.regions)
        total = SIZE * SIZE
        for kind in ("patches", "cuffs", "label"):
            self.assertEqual(round(part[kind] * total), counts[CLASSES.index(kind)], kind)
        # The collar's colour is the collar and the two strips together.
        self.assertEqual(round((part["collar"] + part["strips"]) * total), counts[CLASSES.index("collar")])

    def test_masks_and_boxes(self) -> None:
        mask = region_mask(self.regions, ["sleeve_left", "sleeve_right"])
        self.assertEqual(mask.mode, "L")
        self.assertEqual(mask.getpixel((int(SIZE * 0.1), SIZE // 2)), 255)
        self.assertEqual(mask.getpixel((SIZE // 2, int(SIZE * 0.78))), 0)
        left, top, right, bottom = bounds(self.regions, ["front", "back"])
        self.assertLess(left, SIZE * 0.36)
        self.assertGreater(right, SIZE * 0.64)
        self.assertLess(top, SIZE * 0.1)
        self.assertGreater(bottom, SIZE * 0.9)

    def test_open_armpits_are_closed_by_the_cuts(self) -> None:
        open_maps = made_up.draw_maps(SIZE, gaps=True)
        closed = shares(build_regions(open_maps["normal"], open_maps["taa"]))
        whole = shares(self.regions)
        for name in ("sleeve_left", "sleeve_right", "panel_left", "panel_right"):
            self.assertAlmostEqual(closed[name], whole[name], delta=whole[name] * 0.02, msg=name)
        # Without the cuts the sleeve runs out through the armpit, round the shirt and into the other sleeve.
        no_cuts = dataclasses.replace(SAMPLE_LAYOUT, cuts=())
        with self.assertRaisesRegex(KitError, "inside the sleeve_right .* lies in the sleeve_left"):
            build_regions(open_maps["normal"], open_maps["taa"], no_cuts)

    def test_maps_of_two_sizes_are_refused(self) -> None:
        with self.assertRaisesRegex(KitError, "same size"):
            build_regions(self.maps["normal"].resize((SIZE // 2, SIZE // 2)), self.maps["taa"])

    def test_a_point_that_is_not_in_its_part_is_refused(self) -> None:
        on_seam = dataclasses.replace(SAMPLE_LAYOUT, seeds=(("front", ((400 / 1024, 505 / 1024),)),))
        with self.assertRaisesRegex(KitError, "inside the front .* lies on a seam"):
            build_regions(self.maps["normal"], self.maps["taa"], on_seam)
        off_cloth = dataclasses.replace(SAMPLE_LAYOUT, seeds=(("front", ((10 / 1024, 500 / 1024),)),))
        with self.assertRaisesRegex(KitError, "lies outside the cloth"):
            build_regions(self.maps["normal"], self.maps["taa"], off_cloth)
        no_collar = dataclasses.replace(SAMPLE_LAYOUT, collar=(0.5, 0.78))
        with self.assertRaisesRegex(KitError, "inside the collar"):
            build_regions(self.maps["normal"], self.maps["taa"], no_collar)

    def test_a_layout_names_every_colour_of_taa(self) -> None:
        short = Layout(class_colors=SAMPLE_LAYOUT.class_colors[:3], seeds=SAMPLE_LAYOUT.seeds, collar=SAMPLE_LAYOUT.collar)
        with self.assertRaisesRegex(KitError, "names 3"):
            build_regions(self.maps["normal"], self.maps["taa"], short)

    def test_seams_are_where_normal_tilts(self) -> None:
        seams = seam_mask(self.maps["normal"], SAMPLE_LAYOUT.seam)
        self.assertEqual(seams.getpixel((int(SIZE * 400 / 1024), round(SIZE * 505 / 1024))), 255)
        self.assertEqual(seams.getpixel((SIZE // 2, int(SIZE * 0.78))), 0)
        # A tilt of one or two is the cloth's own unevenness, not a seam.
        uneven = Image.new("RGBA", (4, 4), (129, 126, 0, 255))
        self.assertIsNone(seam_mask(uneven, 3).getbbox())


class CheckPictureTest(unittest.TestCase):
    def test_the_picture_shows_the_map_and_names_every_part(self) -> None:
        maps = made_up.draw_maps(SIZE)
        regions = build_regions(maps["normal"], maps["taa"])
        picture = render_check(regions, seam_mask(maps["normal"], SAMPLE_LAYOUT.seam), width=640)
        self.assertEqual(picture.mode, "RGB")
        self.assertEqual(picture.size[1], 640)
        self.assertGreater(picture.size[0], 640 + 300)
        self.assertEqual(picture.getpixel((320, int(640 * 0.6))), REGION_COLORS[REGION_ID["front"]])
        self.assertEqual({name for name, _, _ in LEGEND}, set(REGIONS))


class SampleSetTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def test_a_whole_set_is_found_by_its_jersey(self) -> None:
        made_up.write_sample(self.dir / "kit", size=64)
        sample = find_sample(self.dir / "kit")
        self.assertEqual(sample.kit, made_up.KIT)
        self.assertEqual(len(KIT_FILES), 18)
        self.assertEqual(sample.open("jersey", "color").size, (128, 128))
        self.assertEqual(file_name("jersey", KitRef(111130, 1, 0), "color"), "jersey_111130_1_0_color.png")

    def test_a_set_with_a_file_missing_is_refused(self) -> None:
        sample = made_up.write_sample(self.dir / "kit", size=64)
        sample.path("weave_jersey", "normal_array_002").unlink()
        with self.assertRaisesRegex(KitError, "not whole.*weave_jersey_4242_1_0_normal_array_002.png"):
            find_sample(self.dir / "kit")

    def test_two_kits_in_one_folder_are_refused(self) -> None:
        made_up.write_sample(self.dir / "kit", size=64)
        made_up.write_sample(self.dir / "kit", kit=KitRef(4243, 0, 0), size=64)
        with self.assertRaisesRegex(KitError, "holds 2 kits"):
            find_sample(self.dir / "kit")

    def test_no_folder_and_no_kit(self) -> None:
        with self.assertRaisesRegex(KitError, "no sample kit set"):
            find_sample(self.dir / "nowhere")
        (self.dir / "empty").mkdir()
        with self.assertRaisesRegex(KitError, "holds no kit"):
            find_sample(self.dir / "empty")

    def test_a_file_that_is_no_picture_is_said_so(self) -> None:
        sample = made_up.write_sample(self.dir / "kit", size=64)
        sample.path("jersey", "taa").write_bytes(b"not a picture")
        with self.assertRaisesRegex(KitError, "cannot be read as a picture"):
            sample.open("jersey", "taa")


class RegionsCommandTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def run_cli(self, *args: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(list(args))
        return code, out.getvalue(), err.getvalue()

    def test_regions_writes_the_map_and_the_picture(self) -> None:
        made_up.write_sample(self.dir / "kit", size=SIZE)
        before = sorted(p.name for p in (self.dir / "kit").iterdir())
        code, out, err = self.run_cli("--sample", str(self.dir / "kit"), "regions", "--out", str(self.dir / "out"))
        self.assertEqual((code, err), (0, ""))
        self.assertIn("kit 4242_1_0", out)
        self.assertIn("Front", out)
        with Image.open(self.dir / "out" / "regions.png") as written:
            self.assertEqual((written.mode, written.size), ("P", (SIZE, SIZE)))
        self.assertTrue((self.dir / "out" / "regions-check.png").is_file())
        # The sample set is read and never changed.
        self.assertEqual(sorted(p.name for p in (self.dir / "kit").iterdir()), before)

    def test_no_sample_set_is_said_in_a_sentence(self) -> None:
        code, out, err = self.run_cli("--sample", str(self.dir / "nowhere"), "regions", "--out", str(self.dir / "out"))
        self.assertEqual(code, 1)
        self.assertIn("kits: There is no sample kit set", err)
        self.assertFalse((self.dir / "out").exists())


@unittest.skipUnless(default_sample().is_dir(), "the sample kit set (reference/kits) is not on this machine")
class RealSampleTest(unittest.TestCase):
    """The layout the tool is told about, held against the kit set FET exported."""

    @classmethod
    def setUpClass(cls) -> None:
        sample = find_sample(default_sample())
        cls.normal, cls.taa = sample.open("jersey", "normal"), sample.open("jersey", "taa")
        cls.regions = build_regions(cls.normal, cls.taa)

    def test_every_part_has_its_share(self) -> None:
        part = shares(self.regions)
        expected = {
            "front": (0.130, 0.142),
            "back": (0.112, 0.122),
            "sleeve_left": (0.097, 0.105),
            "sleeve_right": (0.097, 0.105),
            "panel_left": (0.033, 0.039),
            "panel_right": (0.033, 0.039),
            "hem": (0.012, 0.018),
            "cuffs": (0.014, 0.018),
            "collar": (0.006, 0.008),
            "strips": (0.020, 0.024),
            "label": (0.012, 0.014),
            "patches": (0.168, 0.175),
        }
        for name, (low, high) in expected.items():
            self.assertTrue(low <= part[name] <= high, f"{name}: {part[name]:.4f}")
        self.assertAlmostEqual(part["sleeve_left"], part["sleeve_right"], delta=0.001)
        self.assertAlmostEqual(part["panel_left"], part["panel_right"], delta=0.001)

    def test_its_armpits_are_open_without_the_cuts(self) -> None:
        with self.assertRaises(KitError):
            build_regions(self.normal, self.taa, dataclasses.replace(SAMPLE_LAYOUT, cuts=()))


if __name__ == "__main__":
    unittest.main()
