"""Shorts and socks from the complete local kit_0 home texture set."""

from __future__ import annotations

import shutil
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from .badge import Badge
from .design import Design, Rgb
from .kitset import texture_path
from .paint import save_png
from .sample import BADGE_MAPS, JERSEY_MAPS, KitError, KitRef, file_name

DEFAULT = KitRef(0, 0, 0)
LOWER_FILES = (
    *((part, kind) for part in ("shorts", "socks") for kind in JERSEY_MAPS),
    *((part, kind) for part in ("crest_shorts", "brand_shorts") for kind in BADGE_MAPS),
    *((part, f"{kind}_array_{i:03d}") for part, layers in (("weave_shorts", 1), ("weave_socks", 2))
      for kind in ("coeff", "normal") for i in range(layers)),
)


def tint(grey: Image.Image, base: Rgb, trim: Rgb, socks: bool) -> Image.Image:
    """Keep the sample seams and ribbing. Dark bands and panels are the accent zones."""
    # The neutral fabric is near 230. Shorts inserts peak at 151, sock bands at 122.
    start = 130 if socks else 160
    def channel(v: int, main: int, accent: int) -> int:
        blend = min(1.0, max(0.0, (v - start) / 30))
        shade = 0.78 + 0.22 * min(1.0, v / start)
        return min(255, round(accent * shade * (1 - blend) + main * (v / 230) * blend))
    return Image.merge("RGB", tuple(grey.point([channel(v, a, b) for v in range(256)])
                                     for a, b in zip(base, trim)))


@dataclass
class LowerSet:
    home: Path
    shorts: Image.Image
    socks: Image.Image

    @staticmethod
    def source(home: Path, part: str, kind: str) -> Path:
        return home / ("socks" if part.endswith("socks") else "shorts") / file_name(part, DEFAULT, kind)

    @classmethod
    def load(cls, home: Path) -> LowerSet:
        for part, kind in LOWER_FILES:
            path = cls.source(home, part, kind)
            if not path.is_file():
                raise KitError(f"Incomplete default kit. Missing {path}")
        def grey(part: str) -> Image.Image:
            with Image.open(cls.source(home, part, "color")) as image:
                return image.convert("L")
        return cls(home, grey("shorts"), grey("socks"))

    def write(self, folder: Path, kit: KitRef, design: Design, crest: Badge, maker: Badge) -> list[Path]:
        written = []
        for part, kind in LOWER_FILES:
            dest = texture_path(folder, kit, part, kind)
            dest.parent.mkdir(parents=True, exist_ok=True)
            source = self.source(self.home, part, kind)
            if part == "shorts" and kind == "color":
                save_png(tint(self.shorts, design.shorts or design.body, design.shorts_trim or design.trim, False), dest)
            elif part == "socks" and kind == "color":
                save_png(tint(self.socks, design.socks or design.body, design.socks_trim or design.trim, True), dest)
            elif part in ("brand_shorts", "crest_shorts") and kind in ("color", "normal"):
                badge = crest if part == "crest_shorts" else maker
                image = badge.color if kind == "color" else badge.normal
                with Image.open(source) as target:
                    save_png(image.resize(target.size, Image.Resampling.LANCZOS), dest)
            else:
                shutil.copyfile(source, dest)
            written.append(dest)
        return written
