"""The sample kit set: the textures of one kit as FET exports them (CLAUDE.md section 10).

A kit is a handful of PNG files named `<part>_<team id>_<kit type>_<year>_<map>.png`. Only one
of them holds the design, `jersey_..._color.png`. The others say how the cloth is sewn and
woven, and a painted kit takes them over unchanged under its own name.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from PIL import Image


class KitError(Exception):
    """Something the kit tool cannot work with, said in a sentence for whoever runs it."""


@dataclass(frozen=True)
class KitRef:
    """Which kit a file belongs to: the three numbers in its name."""

    team: int
    slot: int  # 0 home, 1 away, 2 goalkeeper, 3 third, 4 fourth
    year: int

    def __str__(self) -> str:
        return f"{self.team}_{self.slot}_{self.year}"


#: The four maps of the shirt itself. `color` is the design; the other three are taken over.
JERSEY_MAPS = ("color", "normal", "coeff", "taa")
#: The maps of the chest badge and of the maker's logo.
BADGE_MAPS = ("color", "normal", "coeff")
#: The fabric's weave: four layers each of two maps.
WEAVE_MAPS = tuple(f"{kind}_array_{layer:03d}" for kind in ("coeff", "normal") for layer in range(4))

#: Every file of a kit as (part, map), in the order they are written.
KIT_FILES: tuple[tuple[str, str], ...] = (
    *(("jersey", m) for m in JERSEY_MAPS),
    *(("crest", m) for m in BADGE_MAPS),
    *(("brand_jersey", m) for m in BADGE_MAPS),
    *(("weave_jersey", m) for m in WEAVE_MAPS),
)

_JERSEY_COLOR = re.compile(r"^jersey_(\d+)_(\d+)_(\d+)_color\.png$")


def file_name(part: str, kit: KitRef, texture_map: str) -> str:
    """The name FET gives a kit's file, e.g. `jersey_111130_1_0_color.png`."""
    return f"{part}_{kit}_{texture_map}.png"


@dataclass(frozen=True)
class SampleSet:
    """A folder with one whole kit in it."""

    folder: Path
    kit: KitRef

    def path(self, part: str, texture_map: str) -> Path:
        return self.folder / file_name(part, self.kit, texture_map)

    def open(self, part: str, texture_map: str) -> Image.Image:
        path = self.path(part, texture_map)
        try:
            image = Image.open(path)
            image.load()
        except OSError as error:
            raise KitError(f"{path} cannot be read as a picture: {error}") from error
        return image


def find_sample(folder: Path) -> SampleSet:
    """The kit set in a folder. It has to be exactly one kit, with every file a kit has."""
    if not folder.is_dir():
        raise KitError(f"There is no sample kit set at {folder}. It is the folder with the kit textures FET exported (reference/kits).")
    found = [m for m in (_JERSEY_COLOR.match(name) for name in sorted(p.name for p in folder.iterdir())) if m is not None]
    kits = [KitRef(int(m.group(1)), int(m.group(2)), int(m.group(3))) for m in found]
    if len(kits) == 0:
        raise KitError(f"{folder} holds no kit: no file named jersey_<team>_<kit>_<year>_color.png.")
    if len(kits) > 1:
        raise KitError(f"{folder} holds {len(kits)} kits ({', '.join(str(k) for k in kits)}). The kit tool works from one sample set.")
    sample = SampleSet(folder, kits[0])
    missing = [file_name(part, sample.kit, m) for part, m in KIT_FILES if not sample.path(part, m).is_file()]
    if missing:
        raise KitError(f"The sample kit set in {folder} is not whole. Missing: {', '.join(missing)}.")
    return sample
