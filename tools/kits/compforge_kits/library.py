"""The kit library: the pictures a real kit is made from (KITS.md).

Samer's rule: every kit must look like the club's real kit, with its real crest, maker's logo
and sponsors. Those pictures are his to drop into one folder, `data/kits/library` (he answered
on 6 Dec 2026 that he drops the pictures of the real kits himself):

    clubs/<team id> <club name>/   the club's crest (crest.png) and a picture of each real kit
    makers/<name>.png              a maker's logo, on a see-through background
    sponsors/<name>.png            a sponsor's logo, on a see-through background

The folder is under data/, which git leaves alone: crests and logos belong to their owners and
are for personal use only, never to be handed on (KITS.md section 2). A kit names its pieces by
their place in the library, written with forward slashes (`makers/Puma.png`); the engine checks
the same shapes (`isLibraryPath` in packages/engine/src/kits.ts).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from .sample import KitError


@dataclass(frozen=True)
class Kind:
    folder: str
    parts: int  # how many names a place has, the folder's included
    ends: tuple[str, ...]
    shape: str  # how a place of this kind is written, for a sentence


#: The kinds of picture the library holds, as the engine names them.
KINDS = {
    "reference": Kind("clubs", 3, (".png", ".jpg", ".jpeg", ".webp"), "clubs/<the club's folder>/<a png, jpg, jpeg or webp>"),
    "crest": Kind("clubs", 3, (".png",), "clubs/<the club's folder>/<a png>"),
    "maker": Kind("makers", 2, (".png",), "makers/<a png>"),
    "sponsor": Kind("sponsors", 2, (".png",), "sponsors/<a png>"),
}

# A name no folder or file of the library can have: Windows refuses these characters, and a
# name that begins with a space or ends in a dot or a space.
_BAD_NAME = re.compile(r'[\x00-\x1f\\/:*?"<>|]|^\.{1,2}$|[. ]$|^ ')


def is_library_path(value: object, kind: str) -> bool:
    """True when `value` is a place in the library where a picture of this kind can be."""
    if not isinstance(value, str):
        return False
    shape = KINDS[kind]
    parts = value.split("/")
    if len(parts) != shape.parts or parts[0] != shape.folder:
        return False
    if any(part == "" or _BAD_NAME.search(part) for part in parts):
        return False
    name = parts[-1].lower()
    return any(len(name) > len(end) and name.endswith(end) for end in shape.ends)


def library_file(library: Path, place: str, kind: str, what: str) -> Path:
    """The file a place in the library names. Refused when the place is not one of this kind, or the file is not there."""
    if not is_library_path(place, kind):
        raise KitError(f"{what} {place!r} is not a place in the kit library; write it as {KINDS[kind].shape}.")
    path = library.joinpath(*place.split("/"))
    try:
        path.resolve().relative_to(library.resolve())
    except ValueError as error:
        raise KitError(f"{what} {place!r} lies outside the kit library ({library}).") from error
    if not path.is_file():
        raise KitError(f"{what} is not in the kit library: there is no {path}.")
    return path


def club_folder(library: Path, team: int) -> Path | None:
    """A club's folder of the library: the one whose name is its team id, or starts with it and a space
    ("20001 Al Ahly"), as the app makes them. None when the library has none."""
    clubs = library / "clubs"
    if not clubs.is_dir():
        return None
    for folder in sorted(clubs.iterdir()):
        name = folder.name
        if folder.is_dir() and not _BAD_NAME.search(name) and (name == str(team) or name.startswith(f"{team} ")):
            return folder
    return None


def open_picture(path: Path, what: str) -> Image.Image:
    """A picture of the library, read whole."""
    try:
        with Image.open(path) as image:
            image.load()
            return image.copy()
    except OSError as error:
        raise KitError(f"{what} ({path}) cannot be read as a picture: {error}") from error
