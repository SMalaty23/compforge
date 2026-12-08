"""Made-up pictures for the tests, written byte by byte: no picture of a club or of anything else.

`png` writes a PNG of any colour type and depth, with any of the five row filters and with or
without interlacing, so that the reader is checked against every way a PNG can be stored.
"""

from __future__ import annotations

import struct
import zlib
from typing import Callable, Iterable

Pixel = tuple[int, ...]

_ADAM7 = ((0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4), (0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2))
_CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}


def _chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def _pack(samples: list[int], depth: int) -> bytes:
    if depth == 8:
        return bytes(samples)
    if depth == 16:
        return b"".join(struct.pack(">H", s) for s in samples)
    per = 8 // depth
    out = bytearray()
    for i in range(0, len(samples), per):
        byte = 0
        for j, s in enumerate(samples[i : i + per]):
            byte |= s << (8 - depth * (j + 1))
        out.append(byte)
    return bytes(out)


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    return a if pa <= pb and pa <= pc else b if pb <= pc else c


def _filtered(line: bytes, previous: bytes, kind: int, bpp: int) -> bytes:
    out = bytearray([kind])
    for i, x in enumerate(line):
        a = line[i - bpp] if i >= bpp else 0
        b = previous[i]
        c = previous[i - bpp] if i >= bpp else 0
        guess = (0, a, b, (a + b) >> 1, _paeth(a, b, c))[kind]
        out.append((x - guess) & 0xFF)
    return bytes(out)


def png(
    width: int,
    height: int,
    pixel: Callable[[int, int], Pixel],
    *,
    color: int = 6,
    depth: int = 8,
    interlace: bool = False,
    palette: Iterable[tuple[int, int, int]] | None = None,
    trns: bytes | None = None,
    filters: Iterable[int] = (0,),
    damage: bool = False,
) -> bytes:
    """A PNG whose pixel at (x, y) is `pixel(x, y)`: its samples, as many as the colour type has."""
    channels = _CHANNELS[color]
    bpp = max(1, channels * depth // 8)
    kinds = list(filters)
    raw = bytearray()
    passes = _ADAM7 if interlace else ((0, 0, 1, 1),)
    row_number = 0
    for x0, y0, dx, dy in passes:
        columns = (width - x0 + dx - 1) // dx
        rows = (height - y0 + dy - 1) // dy
        if columns == 0 or rows == 0:
            continue
        previous = bytes((columns * channels * depth + 7) // 8)
        for r in range(rows):
            samples: list[int] = []
            for c in range(columns):
                samples.extend(pixel(x0 + c * dx, y0 + r * dy))
            line = _pack(samples, depth)
            raw += _filtered(line, previous, kinds[row_number % len(kinds)], bpp)
            previous = line
            row_number += 1
    head = struct.pack(">IIBBBBB", width, height, depth, color, 0, 0, 1 if interlace else 0)
    out = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", head)
    if palette is not None:
        out += _chunk(b"PLTE", b"".join(bytes(rgb) for rgb in palette))
    if trns is not None:
        out += _chunk(b"tRNS", trns)
    data = _chunk(b"IDAT", zlib.compress(bytes(raw)))
    if damage:
        data = data[:-1] + bytes([data[-1] ^ 0xFF])
    return out + data + _chunk(b"IEND", b"")


def badge(width: int = 120, height: int = 150, *, box: tuple[int, int, int, int] = (20, 30, 100, 140), solid_ground: bool = False, **options: object) -> bytes:
    """A made-up crest: a red box on a see-through ground (or on a white one), RGBA."""
    left, top, right, bottom = box

    def pixel(x: int, y: int) -> Pixel:
        if left <= x < right and top <= y < bottom:
            return (200, 20, 30, 255)
        return (255, 255, 255, 255) if solid_ground else (0, 0, 0, 0)

    return png(width, height, pixel, **options)  # type: ignore[arg-type]


def jpeg(width: int, height: int) -> bytes:
    """The start of a JPEG: enough for its size to be read. A JPEG has no transparency."""
    app0 = b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof0 = b"\xff\xc0" + struct.pack(">HBHHB", 17, 8, height, width, 3) + bytes([1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])
    return b"\xff\xd8" + app0 + sof0 + b"\xff\xda" + struct.pack(">H", 12) + bytes(10) + b"\xff\xd9"
