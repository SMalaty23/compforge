"""The kit maker and the engine say the same.

The engine (packages/engine/src/kits.ts) writes a painted kit's row in teamkits and the list of
kits an export asks for; this tool paints the textures. Each spells the shared words out for
itself, and these tests hold the two together by reading the engine's source.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from compforge_kits import MANIFEST_FORMAT
from compforge_kits.cli import REPO, default_sample
from compforge_kits.design import PART_COLORS, PATTERNS, Design
from compforge_kits.library import KINDS
from compforge_kits.manifest import KITS_DIR, MANIFEST_NAME, SLOT_NAMES
from compforge_kits.paint import Painter
from compforge_kits.sample import find_sample
from compforge_kits.sponsors import DEFAULTS, MIN_WIDTH, PLACES

ENGINE = REPO / "packages" / "engine" / "src" / "kits.ts"


def engine_source() -> str:
    return Path(ENGINE).read_text(encoding="utf-8")


def engine_coverage(source: str) -> dict[str, object]:
    """`KIT_COVERAGE` of the engine: the percent of the shirt's texture each part of a design covers."""
    block = re.search(r"export const KIT_COVERAGE = \{(.*?)\n\} as const", source, re.DOTALL)
    assert block is not None, "KIT_COVERAGE is not where it was in kits.ts"
    body = re.sub(r"/\*\*.*?\*/", "", block.group(1), flags=re.DOTALL)
    coverage: dict[str, object] = {}
    for name, inner in re.findall(r"(\w+): \{([^}]*)\}", body):
        coverage[name] = {key: float(value) for key, value in re.findall(r"(\w+): ([\d.]+)", inner)}
    for name, value in re.findall(r"(\w+): ([\d.]+),", re.sub(r"\{[^}]*\}", "", body)):
        coverage[name] = float(value)
    return coverage


@unittest.skipUnless(ENGINE.is_file(), "the engine's source is not next to the tool")
class SharedWordsTest(unittest.TestCase):
    def test_the_list_of_kits_has_one_name_one_folder_and_one_format(self) -> None:
        source = engine_source()
        self.assertIn(f"export const KITS_FILE = '{MANIFEST_NAME}';", source)
        self.assertIn(f"export const KITS_DIR = '{KITS_DIR}';", source)
        self.assertIn(f"export const KITS_FORMAT = '{MANIFEST_FORMAT}';", source)

    def test_the_patterns_and_the_slots_are_the_same(self) -> None:
        source = engine_source()
        patterns = ", ".join(f"'{pattern}'" for pattern in PATTERNS)
        self.assertIn(f"export const KIT_PATTERNS = [{patterns}] as const;", source)
        self.assertIn("export type KitPartColor = " + " | ".join(f"'{part}'" for part in PART_COLORS) + ";", source)
        slots = ", ".join(f"{slot}: '{name}'" for slot, name in SLOT_NAMES.items())
        self.assertIn(f"const SLOT_NAMES: Readonly<Record<number, string>> = {{ {slots} }};", source)

    def test_sponsors_and_the_kit_library_are_written_the_same(self) -> None:
        source = engine_source()
        places = ", ".join(f"'{place}'" for place in PLACES)
        self.assertIn(f"export const KIT_SPONSOR_PLACES = [{places}] as const;", source)
        self.assertIn(f"export const KIT_SPONSOR_MIN_WIDTH = {MIN_WIDTH};", source)
        for place, (width, at) in DEFAULTS.items():
            self.assertIn(f"  {place}: {{ width: {width}, at: {at} }},", source)
        for kind, shape in KINDS.items():
            ends = ", ".join(f"'{end}'" for end in shape.ends)
            self.assertRegex(source, rf"\n  {kind}: \{{ folder: '{shape.folder}', deep: {shape.parts}, ends: \[{re.escape(ends)}\], shape: [\"']{re.escape(shape.shape)}[\"'] \}},", kind)

    def test_the_engines_numbers_are_read(self) -> None:
        coverage = engine_coverage(engine_source())
        self.assertEqual(sorted(coverage), ["label", "panels", "pattern", "patternOnSleeves", "sleeves", "trim"])
        self.assertEqual(sorted(coverage["pattern"]), sorted(PATTERNS))  # type: ignore[call-overload]
        self.assertEqual(sorted(coverage["patternOnSleeves"]), sorted(PATTERNS))  # type: ignore[call-overload]


@unittest.skipUnless(ENGINE.is_file() and default_sample().is_dir(), "the engine's source or the sample kit set (reference/kits) is not on this machine")
class RealCoverageTest(unittest.TestCase):
    """The engine's numbers for a kit's row, held against what this tool paints on the real sample."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.sample = find_sample(default_sample())
        cls.painter = Painter(cls.sample)
        cls.coverage = engine_coverage(engine_source())

    def second(self, pattern: str, **more: object) -> float:
        design = Design(pattern, (200, 0, 0), (255, 255, 255), (10, 10, 10), **more)  # type: ignore[arg-type]
        return self.painter.shares(design)["second"] * 100

    def test_the_engine_names_the_sample_this_tool_paints_from(self) -> None:
        kit = self.sample.kit
        self.assertIn(f"export const SAMPLE_KIT: KitRef = {{ team: {kit.team}, slot: {kit.slot}, year: {kit.year} }};", engine_source())

    def test_trim_label_sleeves_and_panels(self) -> None:
        plain = self.painter.shares(Design("plain", (200, 0, 0), (255, 255, 255), (10, 10, 10)))
        self.assertAlmostEqual(plain["trim"] * 100, self.coverage["trim"], delta=0.1)
        self.assertAlmostEqual(plain["label"] * 100, self.coverage["label"], delta=0.1)
        self.assertAlmostEqual(self.second("plain", sleeves="second"), self.coverage["sleeves"], delta=0.1)
        self.assertAlmostEqual(self.second("plain", panels="second"), self.coverage["panels"], delta=0.1)

    def test_what_each_pattern_paints_in_the_second_colour(self) -> None:
        sleeves = self.second("plain", sleeves="second")
        for pattern in PATTERNS:
            # With the sleeves in the second colour whole, what is left of the second colour is on front, back and hem.
            on_body = self.second(pattern, sleeves="second") - sleeves
            on_sleeves = self.second(pattern) - on_body
            self.assertAlmostEqual(on_body, self.coverage["pattern"][pattern], delta=0.1, msg=pattern)  # type: ignore[index]
            self.assertAlmostEqual(on_sleeves, self.coverage["patternOnSleeves"][pattern], delta=0.1, msg=pattern)  # type: ignore[index]
        # A pattern that has a side covers as much the other way round.
        for pattern in ("halves", "sash"):
            self.assertAlmostEqual(self.second(pattern, mirror=True), self.second(pattern), delta=0.15, msg=pattern)

    def test_the_sample_painted_as_itself_is_93_and_6_of_a_hundred(self) -> None:
        # What the sample kit's own row in teamkits says: 93 percent in its main colour, 6 in its second.
        shares = self.painter.shares(Design("plain", (221, 221, 221), (221, 221, 221), (30, 30, 30)))
        self.assertEqual(int(shares["body"] * 100), 93)
        self.assertEqual(int((shares["trim"] + shares["label"]) * 100), 6)


if __name__ == "__main__":
    unittest.main()
