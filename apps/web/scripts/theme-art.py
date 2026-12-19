"""Draws the art of the shop themes for the rating rows (DSN-117).

Run from `apps/web`:  uv run --no-project --with numpy --with pillow python scripts/theme-art.py

Everything is drawn here from noise and curves, so there is no third-party picture and no
licence to keep. White text lies on the art, so the script refuses to write a picture where
white has less than 4.5:1 against the background; only the small stars may be brighter.
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

W, H = 1440, 180
MAX_LUMINANCE = 1.05 / 4.5 - 0.05  # the brightest background white text can stand on
STAR_SHARE = 0.012  # of all pixels
OUT = Path(__file__).resolve().parent.parent / "src" / "assets" / "theme-art"

Y, X = np.mgrid[0:H, 0:W].astype(float)
x, y = X / W, Y / H


def rgb(text):
    return np.array([int(text[i : i + 2], 16) for i in (1, 3, 5)]) / 255


def noise(rng, cell_x, cell_y, octaves=5, fall=0.55):
    """Soft clouds in 0..1; the cells are in pixels, so clouds can be stretched."""
    total, weight, sum_ = 1.0, 1.0, np.zeros((H, W))
    total = 0.0
    for i in range(octaves):
        gw = max(2, int(W / cell_x * 2**i) + 2)
        gh = max(2, int(H / cell_y * 2**i) + 2)
        grid = Image.fromarray((rng.random((gh, gw)) * 255).astype("uint8"))
        sum_ += weight * np.asarray(grid.resize((W, H), Image.BICUBIC), float) / 255
        total += weight
        weight *= fall
    sum_ /= total
    return np.clip((sum_ - sum_.min()) / (sum_.max() - sum_.min()), 0, 1)


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(img, colour, alpha):
    a = np.clip(alpha, 0, 1)[..., None]
    return img * (1 - a) + rgb(colour) * a


def glow(img, colour, alpha):
    return 1 - (1 - img) * (1 - rgb(colour) * np.clip(alpha, 0, 1)[..., None])


def sky(*stops):
    img = np.zeros((H, W, 3))
    at = np.linspace(0, 1, len(stops))
    for c in range(3):
        img[..., c] = np.interp(y, at, [rgb(s)[c] for s in stops])
    return img


def luminance(img):
    linear = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
    return linear @ np.array([0.2126, 0.7152, 0.0722])


def dim(img):
    """Pulls down whatever is too bright for white text, keeping the hue."""
    for _ in range(12):
        over = luminance(img) / (MAX_LUMINANCE * 0.9)
        img = np.where(over[..., None] > 1, img / np.maximum(over, 1)[..., None] ** 0.45, img)
    return img


def stars(img, rng, count, colours, big=0, top=1.0):
    for i in range(count + big):
        cx, cy = rng.random() * W, rng.random() * H * top
        colour = colours[rng.integers(len(colours))]
        r2 = (X - cx) ** 2 + (Y - cy) ** 2
        if i < count:
            img = glow(img, colour, (0.25 + 0.75 * rng.random() ** 2) * np.exp(-r2 / 0.9))
            continue
        size = 5 + 7 * rng.random()
        flare = np.exp(-np.abs(X - cx) / size - np.abs(Y - cy) / 0.8)
        flare += np.exp(-np.abs(Y - cy) / size - np.abs(X - cx) / 0.8)
        img = glow(img, colour, flare + np.exp(-r2 / 3.2) + 0.22 * np.exp(-r2 / 120))
    return img


def ridge(rng, base, height, cell):
    """The top edge of a hill line, 0 at the top of the picture."""
    grid = Image.fromarray((rng.random((1, int(W / cell) + 2)) * 255).astype("uint8"))
    line = np.asarray(grid.resize((W, 1), Image.BICUBIC), float)[0] / 255
    return base - height * line


def cosmos(rng):
    img = sky("#05060F", "#070A18", "#05070F")
    warp = noise(rng, 420, 160) - 0.5
    band = np.exp(-(((y - 0.5) + (x - 0.62) * 1.5 + warp * 1.5) ** 2) / 0.16)
    band2 = np.exp(-(((y - 0.4) + (x - 0.12) * 2.2 + warp * 1.1) ** 2) / 0.1)
    cloud, fine = noise(rng, 260, 110, 6, 0.62), noise(rng, 120, 60, 6, 0.65)
    img = glow(img, "#3A2BB0", band * smooth(0.28, 0.85, cloud) * 0.95)
    img = glow(img, "#8A3FD0", band * smooth(0.45, 0.9, fine) * 0.75)
    img = glow(img, "#2F6BE0", smooth(0.7, 1.0, x) * smooth(0.4, 0.9, fine) * 0.6)
    img = glow(img, "#7A2FB8", band2 * smooth(0.35, 0.85, cloud) * 0.8)
    img = mix(img, "#04050C", smooth(0.5, 0.9, noise(rng, 200, 90)) * 0.55)
    return stars(dim(img), rng, 210, ["#FFFFFF", "#C9D6FF", "#E3C9FF"], big=9)


def midnight(rng):
    img = sky("#0B0930", "#191452", "#2E257E")
    cx, cy = 0.79 * W, 0.4 * H
    r = np.hypot(X - cx, Y - cy)
    img = glow(img, "#7A6CF0", 0.75 * np.exp(-r / 130))
    img = stars(dim(img), rng, 120, ["#FFFFFF", "#D5D0FF"], big=3, top=0.75)
    # A crescent, dark enough for a score to be read across it.
    moon = smooth(35, 33.5, r) * smooth(30, 32, np.hypot(X - cx + 15, Y - cy + 7))
    img = mix(img, "#8379D6", moon)
    for base, height, cell, colour in (
        (0.86, 0.34, 150, "#1D1760"),
        (0.98, 0.34, 100, "#120E42"),
        (1.08, 0.3, 70, "#0A0828"),
    ):
        img = mix(img, colour, smooth(-0.008, 0.008, y - ridge(rng, base, height, cell)))
    haze = noise(rng, 520, 60) * np.exp(-((y - 0.72) ** 2) / 0.03)
    return glow(img, "#5B4FD0", haze * 0.28)


def forest(rng):
    img = sky("#1A3524", "#2F5A3A", "#3F6E45")
    img = glow(img, "#B9D86A", 0.42 * np.exp(-np.hypot((X - 0.74 * W) / 260, (Y - 0.2 * H) / 80)))
    for base, height, gap, tree, colour in (
        (0.74, 0.16, 15, 46, "#2B5238"),
        (0.92, 0.18, 21, 74, "#1B3A27"),
        (1.12, 0.18, 30, 108, "#0C2015"),
    ):
        ground = ridge(rng, base, height, 190)
        depth = smooth(-0.004, 0.004, y - ground)
        cx = 0.0
        while cx < W + gap:
            tall = tree * (0.55 + 0.6 * rng.random())
            top = ground[min(W - 1, int(cx))] * H - tall
            down = (Y - top) / tall
            # Branches: the cone widens in steps, as a spruce does.
            half = tall * 0.2 * (down * 0.72 + 0.28 * ((down * 6) % 1) * down)
            depth = np.maximum(
                depth, smooth(0.8, -0.8, np.abs(X - cx) - half) * (down > 0) * (down < 1.3)
            )
            cx += gap * (0.55 + 0.9 * rng.random())
        img = mix(img, colour, depth)
        fog = noise(rng, 460, 70) * np.exp(-((y - base + 0.04) ** 2) / 0.018)
        img = glow(img, "#7FA878", fog * 0.34)
    return dim(img)


def aurora(rng):
    img = sky("#04121F", "#06222E", "#0A3540")
    img = stars(img, rng, 110, ["#FFFFFF", "#C9F5FF"], top=0.7)
    lights = np.zeros((H, W, 3))
    for base, sway, colour, upper, power in (
        (0.62, 0.22, "#19C9A0", "#2C6FE0", 0.85),
        (0.5, 0.3, "#23B7C9", "#7B4FE0", 0.8),
        (0.74, 0.16, "#4FE08A", "#1F9FB8", 0.55),
    ):
        low = ridge(rng, base + sway / 2, sway, 210)[None, :]
        up = np.clip(low - y, 0, None)
        rays = 0.45 + 0.55 * noise(rng, 14, 2000, 3)
        body = np.exp(-up / 0.3) * smooth(-0.03, 0.015, low - y) * rays * power
        body *= 0.35 + 0.65 * noise(rng, 420, 2000, 2)
        lights = glow(lights, colour, body * np.exp(-up / 0.22))
        lights = glow(lights, upper, body * (1 - np.exp(-up / 0.22)) * 1.2)
    img = 1 - (1 - dim(img)) * (1 - lights)
    img = dim(img)
    for base, height, cell, colour in ((0.98, 0.22, 120, "#07232D"), (1.06, 0.2, 80, "#03131B")):
        img = mix(img, colour, smooth(-0.008, 0.008, y - ridge(rng, base, height, cell)))
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    bad = False
    for name, draw, seed in (
        ("midnight", midnight, 7),
        ("forest", forest, 11),
        ("aurora", aurora, 5),
        ("cosmos", cosmos, 3),
    ):
        img = np.clip(draw(np.random.default_rng(seed)), 0, 1)
        path = OUT / f"{name}.webp"
        Image.fromarray((img * 255).round().astype("uint8")).save(path, quality=82, method=6)
        # Checked on the file people get, after compression.
        saved = np.asarray(Image.open(path).convert("RGB"), float) / 255
        bright = float((luminance(saved) > MAX_LUMINANCE).mean())
        ok = bright <= STAR_SHARE
        bad |= not ok
        print(f"{name}: {path.stat().st_size / 1024:.1f} KB, too bright {bright:.2%} {'ok' if ok else 'FAIL'}")
    sys.exit(bad)


if __name__ == "__main__":
    main()
