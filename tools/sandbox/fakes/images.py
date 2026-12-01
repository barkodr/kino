"""Pictures for the fake metahub: posters, backgrounds, logos and episode stills, drawn with Pillow and kept in memory"""
import hashlib
import io
from functools import lru_cache

from PIL import Image, ImageDraw

from media import font

SIZES = {"poster": (300, 450), "background": (960, 540), "logo": (480, 140), "thumb": (480, 270)}


def hue_color(key, light=False):
    n = int(hashlib.md5(key.encode()).hexdigest()[:6], 16)
    r, g, b = (n >> 16) & 255, (n >> 8) & 255, n & 255
    if light:
        return (128 + r // 2, 128 + g // 2, 128 + b // 2)
    return (r // 2 + 20, g // 2 + 20, b // 2 + 20)


@lru_cache(maxsize=512)
def draw(kind, key, text):
    w, h = SIZES[kind]
    if kind == "logo":
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.text((10, 40), text.upper(), fill=(255, 255, 255, 255), font=font(44))
    elif kind in ("background", "thumb"):
        # Like most real banner art and episode stills: a picture with NO title in it, so a card that relies on it alone looks anonymous
        im = Image.new("RGB", (w, h), hue_color(key))
        d = ImageDraw.Draw(im)
        light = hue_color(key, True)
        for i in range(0, w + h, 60):
            d.line([(i, 0), (i - h, h)], fill=light, width=14)
        d.ellipse([w * 0.55, h * 0.15, w * 0.9, h * 0.8], fill=(240, 240, 240))
    else:
        im = Image.new("RGB", (w, h), hue_color(key))
        d = ImageDraw.Draw(im)
        d.rectangle([8, 8, w - 9, h - 9], outline=hue_color(key, True), width=4)
        d.text((20, h // 2 - 40), text, fill=(255, 255, 255), font=font(28 if kind != "poster" else 26))
        d.text((20, h // 2 + 4), kind.upper(), fill=(230, 230, 230), font=font(18))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()
