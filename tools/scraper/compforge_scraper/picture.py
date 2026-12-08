"""What a picture is, read from its bytes: a PNG or a JPEG, how large, and whether some of it is
see-through. Standard library only, like the rest of the scraper.

A club's crest becomes a texture of its own in the game, on a see-through ground (CLAUDE.md
section 10). The kit maker refuses a picture whose every pixel is solid, one with nothing
visible in it, and one whose visible part is under 64 pixels on its longer side (its badge.py).
This module reads the same three things here, so that a crest the kit maker would refuse is
said to be one as soon as it is read, and is never offered for the kit library.

A PNG is unpacked pixel by pixel for its transparency: its alpha, the see-through entries of its
palette, or its one see-through colour. A JPEG has no transparency at all.
"""

from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
#: The kit maker's least size of what is visible in a crest or a logo (tools/kits, badge.py MIN_EDGE).
MIN_EDGE = 64
#: Larger than any crest a page shows: a picture of more pixels than this is not unpacked.
MAX_PIXELS = 40_000_000

# Adam7: (first column, first row, column step, row step) of the seven passes of an interlaced PNG.
_ADAM7 = ((0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2))
# Samples a pixel has, by colour type: grey, -, RGB, palette, grey and alpha, -, RGBA.
_CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
_DEPTHS = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}


class PictureError(Exception):
    """The bytes are not a picture this module reads. The message says what they are not."""


@dataclass(frozen=True)
class PictureFacts:
    #: "png" or "jpeg".
    format: str
    width: int
    height: int
    #: Some pixel is less than solid.
    see_through: bool
    #: The size of the box round every pixel that is not wholly see-through; None when none is.
    visible: tuple[int, int] | None

    def refusal(self) -> str | None:
        """Why the kit maker would refuse this as a crest, in words; None when it would not."""
        if not self.see_through:
            what = "a JPEG, which has no see-through pixels" if self.format == "jpeg" else "every pixel of it is solid"
            return f"it has no see-through background ({what}), so it would show as a square on the shirt"
        if self.visible is None:
            return "it is see-through everywhere: there is nothing in it to put on a shirt"
        if max(self.visible) < MIN_EDGE:
            return f"what is visible of it is only {self.visible[0]}x{self.visible[1]} pixels; a crest needs {MIN_EDGE} or more on its longer side"
        return None


def inspect(data: bytes) -> PictureFacts:
    """What a PNG or a JPEG is. PictureError for anything else, and for a file that is cut off or broken."""
    if data.startswith(PNG_SIGNATURE):
        return _png(data)
    if data.startswith(b"\xff\xd8\xff"):
        return _jpeg(data)
    return _not_a_picture(data)


def _not_a_picture(data: bytes) -> PictureFacts:
    start = data[:200].lstrip().lower()
    if start.startswith((b"<!doctype html", b"<html")):
        raise PictureError("it is a web page, not a picture")
    if start.startswith(b"<svg") or (start.startswith(b"<?xml") and b"<svg" in data[:2000].lower()):
        raise PictureError("it is an SVG drawing, which the kit maker does not read")
    raise PictureError("it is neither a PNG nor a JPEG")


# ---------------------------------------------------------------------------
# PNG
# ---------------------------------------------------------------------------


def _chunks(data: bytes) -> list[tuple[bytes, bytes]]:
    out: list[tuple[bytes, bytes]] = []
    at = len(PNG_SIGNATURE)
    while at + 8 <= len(data):
        (length,) = struct.unpack(">I", data[at : at + 4])
        kind = data[at + 4 : at + 8]
        body = data[at + 8 : at + 8 + length]
        if len(body) != length or at + 12 + length > len(data):
            raise PictureError("the PNG is cut off")
        if zlib.crc32(kind + body) != struct.unpack(">I", data[at + 8 + length : at + 12 + length])[0]:
            raise PictureError(f"a {kind.decode('latin-1')} part of the PNG is damaged")
        out.append((kind, body))
        at += 12 + length
        if kind == b"IEND":
            return out
    raise PictureError("the PNG is cut off")


def _unfilter(raw: bytes, offset: int, rows: int, stride: int, bpp: int) -> tuple[list[bytes], int]:
    """The rows of one (pass of a) picture with their filters undone, and where its data ends."""
    out: list[bytes] = []
    previous = bytearray(stride)
    for _row in range(rows):
        if offset + 1 + stride > len(raw):
            raise PictureError("the PNG has fewer rows than it says")
        kind = raw[offset]
        line = bytearray(raw[offset + 1 : offset + 1 + stride])
        offset += 1 + stride
        if kind == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 0xFF
        elif kind == 2:
            for i in range(stride):
                line[i] = (line[i] + previous[i]) & 0xFF
        elif kind == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + previous[i]) >> 1)) & 0xFF
        elif kind == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = previous[i]
                c = previous[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 0xFF
        elif kind != 0:
            raise PictureError("a row of the PNG has a filter no PNG has")
        out.append(bytes(line))
        previous = line
    return out, offset


def _samples(line: bytes, count: int, depth: int) -> list[int]:
    """The first `count` samples of a row of samples `depth` bits each."""
    if depth == 8:
        return list(line[:count])
    if depth == 16:
        return [line[i] << 8 | line[i + 1] for i in range(0, count * 2, 2)]
    per = 8 // depth
    mask = (1 << depth) - 1
    out = []
    for i in range(count):
        byte = line[i // per]
        out.append((byte >> (8 - depth * (i % per + 1))) & mask)
    return out


def _png(data: bytes) -> PictureFacts:
    chunks = _chunks(data)
    if not chunks or chunks[0][0] != b"IHDR" or len(chunks[0][1]) != 13:
        raise PictureError("the PNG does not start with its header")
    width, height, depth, color, compression, filtering, interlace = struct.unpack(">IIBBBBB", chunks[0][1])
    if color not in _CHANNELS or depth not in _DEPTHS[color] or compression != 0 or filtering != 0 or interlace not in (0, 1):
        raise PictureError("the PNG's header says something no PNG says")
    if width == 0 or height == 0 or width * height > MAX_PIXELS:
        raise PictureError(f"the PNG says it is {width}x{height} pixels, which is no crest")
    palette_alpha = b""
    key: tuple[int, ...] | None = None
    packed = bytearray()
    for kind, body in chunks[1:]:
        if kind == b"tRNS":
            if color == 3:
                palette_alpha = body
            elif color == 0 and len(body) >= 2:
                key = struct.unpack(">H", body[:2])
            elif color == 2 and len(body) >= 6:
                key = struct.unpack(">HHH", body[:6])
        elif kind == b"IDAT":
            packed += body
    try:
        raw = zlib.decompress(bytes(packed))
    except zlib.error as e:
        raise PictureError(f"the PNG's pixels cannot be unpacked ({e})") from e

    channels = _CHANNELS[color]
    bpp = max(1, channels * depth // 8)
    solid = (1 << depth) - 1 if color in (4, 6) else 255
    passes = _ADAM7 if interlace == 1 else ((0, 0, 1, 1),)
    # The alpha of every palette entry, for reading a row of a palette picture at once.
    palette_table = bytes(palette_alpha[i] if i < len(palette_alpha) else 255 for i in range(256))
    offset = 0
    see_through = False
    left, top, right, bottom = width, height, -1, -1
    for x0, y0, dx, dy in passes:
        columns = (width - x0 + dx - 1) // dx
        rows = (height - y0 + dy - 1) // dy
        if columns == 0 or rows == 0:
            continue
        stride = (columns * channels * depth + 7) // 8
        lines, offset = _unfilter(raw, offset, rows, stride, bpp)
        for r, line in enumerate(lines):
            if depth == 8 and color in (3, 4, 6):
                # Eight bits a sample, with an alpha or a palette: the row's alphas as bytes, read at once.
                alphas = line[:columns].translate(palette_table) if color == 3 else line[channels - 1 :: channels][:columns]
                if not see_through and min(alphas) < 255:
                    see_through = True
                rest = alphas.lstrip(b"\x00")
                if rest:
                    first, last = columns - len(rest), len(alphas.rstrip(b"\x00")) - 1
                    y = y0 + r * dy
                    left, right = min(left, x0 + first * dx), max(right, x0 + last * dx)
                    top, bottom = min(top, y), max(bottom, y)
                continue
            samples = _samples(line, columns * channels, depth)
            for c in range(columns):
                pixel = samples[c * channels : (c + 1) * channels]
                if color == 6 or color == 4:
                    alpha = pixel[-1]
                elif color == 3:
                    index = pixel[0]
                    alpha = palette_alpha[index] if index < len(palette_alpha) else 255
                else:
                    alpha = 0 if key is not None and tuple(pixel) == key else solid
                if alpha < solid:
                    see_through = True
                if alpha > 0:
                    x, y = x0 + c * dx, y0 + r * dy
                    left, top, right, bottom = min(left, x), min(top, y), max(right, x), max(bottom, y)
    visible = None if right < 0 else (right - left + 1, bottom - top + 1)
    return PictureFacts("png", width, height, see_through, visible)


# ---------------------------------------------------------------------------
# JPEG
# ---------------------------------------------------------------------------

#: The markers that start a frame and say its size (not 0xC4, 0xC8 and 0xCC, which are something else).
_FRAMES = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}


def _jpeg(data: bytes) -> PictureFacts:
    at = 2
    while at + 4 <= len(data):
        if data[at] != 0xFF:
            raise PictureError("the JPEG is damaged")
        marker = data[at + 1]
        if marker == 0xFF:
            at += 1
            continue
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            at += 2
            continue
        (length,) = struct.unpack(">H", data[at + 2 : at + 4])
        if marker in _FRAMES:
            if at + 9 > len(data):
                break
            height, width = struct.unpack(">HH", data[at + 5 : at + 9])
            if width == 0 or height == 0:
                raise PictureError("the JPEG does not say how large it is")
            return PictureFacts("jpeg", width, height, False, (width, height))
        if marker == 0xDA:
            break
        at += 2 + length
    raise PictureError("the JPEG does not say how large it is")
