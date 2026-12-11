"""A transparent, front-only menu picture made from the exported shirt and badges."""

from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

from .mock import with_badges
from .paint import Painter
from .sample import KitRef


def mini_name(kit: KitRef) -> str:
    return f"j{kit.slot}_{kit.team}_{kit.year}.png"


@lru_cache(maxsize=1)
def _shape() -> tuple[Image.Image, Image.Image]:
    # Draw one side and reflect it so the sleeve silhouette and shadows stay symmetric.
    half = [(256, 66), (244, 65), (231, 60), (220, 51), (212, 40), (208, 27),
            (164, 39), (105, 60), (94, 68), (82, 83), (13, 186), (15, 191),
            (94, 232), (98, 231), (114, 204), (117, 269), (112, 394), (107, 475),
            (110, 479), (165, 485), (218, 488), (256, 489)]
    mask = Image.new("L", (1024, 1024))
    points = half + [(512-x, y) for x, y in reversed(half)]
    ImageDraw.Draw(mask).polygon([(x*2, y*2) for x, y in points], fill=255)
    shade = Image.new("L", (512, 512), 255)
    draw = ImageDraw.Draw(shade)
    for x in (0, 512):
        side = 1 if not x else -1
        for triangle, tone in [
            ([(111,162), (148,420), (91,483)], 212),
            ([(115,208), (175,259), (122,220)], 193),
            ([(102,234), (73,212), (115,122)], 190),
            ([(147,486), (158,318), (163,486)], 228),
            ([(184,485), (200,391), (195,485)], 232),
            ([(100,66), (147,49), (112,166)], 236),
        ]:
            draw.polygon([(x + side*u, v) for u, v in triangle], fill=tone)
    return mask.resize((512, 512), Image.Resampling.LANCZOS), shade.filter(ImageFilter.GaussianBlur(5))


def minikit(painter: Painter, texture: Image.Image, crest: Image.Image, maker: Image.Image) -> Image.Image:
    """Keep the printed sponsors and overlay the two badges using the preview positions."""
    # Resize before compositing so a batch need not allocate several 2048px layers per kit.
    size = 1024
    cloth = texture.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    geometry = painter.geometry
    top = round(geometry.shoulder * size)
    middle = round(geometry.centre * size)
    width = round(geometry.width * size)
    height = round(geometry.length * size)
    left, right = middle - width//2, middle + width//2
    # Fold the sleeves down. Sample the outer edge for the cuffs and keep the two sides distinct.
    shirt = Image.new("RGB", (512, 512))
    for flip in (False, True):
        source = ImageOps.mirror(cloth) if flip else cloth
        reach = size-right if flip else left
        sleeve = source.crop((0, top, max(1, round(reach*.90)), top+round(height*.32)))
        sleeve = sleeve.resize((170, 124), Image.Resampling.LANCZOS)
        sleeve = sleeve.rotate(60, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=sleeve.getpixel((85, 62)))
        if flip:
            sleeve = ImageOps.mirror(sleeve)
        shirt.paste(sleeve, (512-7-sleeve.width if flip else 7, 44))
    chest = with_badges(painter, cloth, crest, maker)
    inset = round(width*.026)
    body = chest.crop((left+inset, top, right-inset, top+height))
    shirt.paste(body.resize((302, 464), Image.Resampling.LANCZOS), (105, 26))
    mask, light = _shape()
    result = ImageChops.multiply(shirt, light.convert("RGB"))
    result.putalpha(mask)
    return result
