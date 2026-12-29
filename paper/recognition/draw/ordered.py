"""A picture with several objects, and the ones to pick in order. Font characters, computed icons, and tiles with strokes on them.

Characters and tiles are asked for by name, as text. Icons have no name: a strip shows them in order.
"""
import math

import numpy as np
from PIL import Image, ImageDraw

from .base import clouds, distance, grid, hsl, image, mix, smooth, turned
from .glyphs import SKELETONS, arc

WIDTH, HEIGHT = 320, 190

# Characters whose form is the same in the simplified, traditional and Japanese fonts used here.
CHARACTERS = {
    'test': '\u5c71\u6c34\u706b\u6728\u91d1\u65e5\u661f\u96e8\u82b1\u77f3\u7530\u7c73\u7af9\u725b\u7f8a\u53e3\u624b\u8033\u5fc3\u5929\u4e0a\u5de6\u4e2d\u5317\u529b',
    'dev': '\u571f\u6708\u96ea\u8349\u79be\u866b\u8db3\u5927\u5c0f\u4e0b\u53f3\u897f\u5357\u5200\u5f13\u76ee',
}

LAYOUTS = {
    'grid': [(44 + 77 * i, 52 + 86 * j) for j in range(2) for i in range(4)],
    'stagger': [(44 + 77 * i, 44 + 78 * j + 24 * (i % 2)) for j in range(2) for i in range(4)],
    'ring': [(38, 95), (82, 40), (160, 32), (238, 40), (282, 95), (238, 150), (160, 158), (82, 150)],
    'fan': [(40 + 60 * i, 48 + 12 * abs(i - 2)) for i in range(5)] + [(85 + 75 * i, 140) for i in range(3)],
    'hex': [(60 + 100 * i, y) for y in (34, 156) for i in range(3)] + [(108, 95), (212, 95)],
    'columns': [(60, y) for y in (34, 95, 156)] + [(160, 60), (160, 130)] + [(260, y) for y in (34, 95, 156)],
    'diagonal': [(40 + 80 * i + 34 * j, 45 + 48 * j) for j in range(3) for i in range(3)][:8],
    'rows': [(50 + 73 * i, 60 + 72 * j) for j in range(2) for i in range(4)],
}


def _spots(dice, template, count, reach):
    """Centres far enough apart that no answer can lie within reach of two objects."""
    apart = 2 * reach + 2
    spots = []
    if template == 'scatter':
        while len(spots) < count:
            at = (dice.uniform(34, WIDTH - 34), dice.uniform(34, HEIGHT - 34))
            if all(math.dist(at, other) >= apart for other in spots):
                spots.append(at)
            elif dice.random() < 0.002:
                spots = []
        return spots
    for x, y in dice.sample(LAYOUTS[template], count):
        while True:
            at = (x + dice.uniform(-4, 4), y + dice.uniform(-4, 4))
            if all(math.dist(at, other) >= apart for other in spots):
                break
        spots.append(at)
    return spots


def _pick(dice, pool, count, never):
    """Different objects, none of them easily taken for another one of the same picture."""
    chosen, pool = [], list(pool)
    dice.shuffle(pool)
    for item in pool:
        if len(chosen) < count and not any(item in group and set(group) & set(chosen) for group in never):
            chosen.append(item)
    assert len(chosen) == count
    return chosen


def characters(dice, level, template, asset, design, fonts):
    """Characters of a font, filled and turned, on a ground of pale discs."""
    split = 'dev' if template == 'scatter' else 'test'
    count = level['targets'] + level['others']
    chosen = _pick(dice, CHARACTERS[split], count, design['neverTogether']['characters'])
    spots = _spots(dice, template, count, design['tolerance']['pointPx'])
    hue = dice.random()
    picture = Image.new('RGB', (WIDTH, HEIGHT), tuple(map(int, hsl(hue, 0.3, 0.92))))
    pen = ImageDraw.Draw(picture)
    for _ in range(level['clutter']):
        x, y, s = dice.randint(0, WIDTH), dice.randint(0, HEIGHT), dice.randint(6, 22)
        pen.ellipse((x - s, y - s, x + s, y + s), fill=tuple(map(int, hsl(dice.random(), 0.4, dice.uniform(0.78, 0.9)))))
    for char, (x, y) in zip(chosen, spots):
        font = fonts.get(asset, dice.randint(36, 42))
        tile = Image.new('L', (72, 72), 0)
        ImageDraw.Draw(tile).text((36, 36), char, font=font, fill=255, anchor='mm')
        tile = tile.rotate(dice.around(0, level['turn']), resample=Image.Resampling.BICUBIC)
        ink = tuple(map(int, hsl(dice.random(), 0.65, 0.9 * (1 - level['depth']))))
        at = (round(x) - 36, round(y) - 36)
        picture.paste(ink, (*at, at[0] + 72, at[1] + 72), tile)
    points = [[round(x), round(y)] for x, y in spots[:level['targets']]]
    return {'canvas': picture}, {'names': chosen[:level['targets']], 'points': points}


def _ellipse(cx, cy, rx, ry, start=0, end=360, steps=28):
    return arc(cx, cy, rx, ry, start, end, steps)


_HEART = [(0.03 * 16 * math.sin(t) ** 3, -0.03 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) - 0.02) for t in (2 * math.pi * i / 40 for i in range(40))]
_STAR = [(r * math.sin(math.pi * i / 5), 0.02 - r * math.cos(math.pi * i / 5)) for i in range(10) for r in [0.5 if i % 2 == 0 else 0.2]]
# Closed outlines on a square from -0.5 to 0.5. Where two overlap there is a hole.
ICONS = {
    'star': [_STAR],
    'heart': [_HEART],
    'moon': [[*_ellipse(0, 0, 0.46, 0.46, -60, -300), *_ellipse(0.2, 0, 0.38, 0.4, -270, -90)]],
    'house': [[(-0.5, -0.02), (0, -0.48), (0.5, -0.02), (0.36, -0.02), (0.36, 0.46), (-0.36, 0.46), (-0.36, -0.02)], [(-0.1, 0.46), (-0.1, 0.14), (0.12, 0.14), (0.12, 0.46)]],
    'fish': [[*_ellipse(-0.1, 0, 0.38, 0.24, 20, 340), (0.48, -0.28), (0.4, 0), (0.48, 0.28)], _ellipse(-0.3, -0.06, 0.045, 0.045)],
    'bolt': [[(0.12, -0.5), (-0.3, 0.08), (-0.03, 0.08), (-0.14, 0.5), (0.3, -0.12), (0.03, -0.12)]],
    'flag': [[(-0.36, -0.48), (-0.26, -0.48), (-0.26, -0.42), (0.44, -0.2), (-0.26, 0.04), (-0.26, 0.5), (-0.36, 0.5)]],
    'cup': [[(-0.42, -0.36), (0.22, -0.36), (0.16, 0.42), (-0.36, 0.42)], _ellipse(0.3, -0.06, 0.18, 0.2, -110, 110) + _ellipse(0.28, -0.06, 0.1, 0.12, 100, -100)],
    'key': [_ellipse(-0.27, 0, 0.22, 0.22), _ellipse(-0.27, 0, 0.1, 0.1), [(-0.05, -0.05), (0.48, -0.05), (0.48, 0.22), (0.38, 0.22), (0.38, 0.06), (0.28, 0.06), (0.28, 0.18), (0.18, 0.18), (0.18, 0.06), (-0.05, 0.06)]],
    'umbrella': [[*_ellipse(0, 0, 0.48, 0.46, 180, 360), (0.05, 0), (0.05, 0.36), *_ellipse(-0.08, 0.36, 0.13, 0.13, 0, 180), (-0.13, 0.36), (-0.05, 0.36), (-0.05, 0)]],
    'leaf': [[(-0.46, 0.46), *_ellipse(0.1, 0.36, 0.5, 0.82, 170, 275, 14), (0.44, -0.44), *_ellipse(-0.32, -0.1, 0.78, 0.48, 0, 85, 14)], [(-0.34, 0.32), (0.22, -0.28), (0.26, -0.24), (-0.28, 0.36)]],
    'bell': [[*_ellipse(0, -0.12, 0.27, 0.32, 180, 360), (0.3, 0.16), (0.44, 0.28), (-0.44, 0.28), (-0.3, 0.16)], _ellipse(0, 0.38, 0.1, 0.09)],
    'cross': [[(-0.5, -0.32), (-0.32, -0.5), (0, -0.18), (0.32, -0.5), (0.5, -0.32), (0.18, 0), (0.5, 0.32), (0.32, 0.5), (0, 0.18), (-0.32, 0.5), (-0.5, 0.32), (-0.18, 0)]],
    'arrow': [[(-0.12, 0.5), (-0.12, -0.04), (-0.4, -0.04), (0, -0.5), (0.4, -0.04), (0.12, -0.04), (0.12, 0.5)]],
    'hourglass': [[(-0.38, -0.5), (0.38, -0.5), (0.05, 0), (0.38, 0.5), (-0.38, 0.5), (-0.05, 0)]],
    'crown': [[(-0.48, 0.36), (-0.48, -0.34), (-0.22, 0), (0, -0.42), (0.22, 0), (0.48, -0.34), (0.48, 0.36)]],
    'ring': [_ellipse(0, 0, 0.47, 0.47), _ellipse(0, 0, 0.24, 0.24)],
    'tee': [[(-0.46, -0.46), (0.46, -0.46), (0.46, -0.18), (0.14, -0.18), (0.14, 0.48), (-0.14, 0.48), (-0.14, -0.18), (-0.46, -0.18)]],
    'stairs': [[(-0.48, 0.46), (-0.48, 0.16), (-0.16, 0.16), (-0.16, -0.14), (0.16, -0.14), (0.16, -0.46), (0.48, -0.46), (0.48, 0.46)]],
    'wedge': [[(-0.46, 0.4), (0.46, 0.4), (-0.46, -0.44)]],
    'drop': [[(0, -0.5), *_ellipse(0, 0.16, 0.34, 0.33, -25, 205)]],
    'bars': [[(-0.46, 0.46), (-0.46, 0), (-0.22, 0), (-0.22, 0.46)], [(-0.12, 0.46), (-0.12, -0.46), (0.12, -0.46), (0.12, 0.46)], [(0.22, 0.46), (0.22, -0.2), (0.46, -0.2), (0.46, 0.46)]],
}


def _cover(x, y, outlines, fine=4):
    """How much of each pixel the outlines cover, by the even-odd rule on finer points."""
    total = np.zeros(x.shape)
    for step in range(fine * fine):
        u, v = x + ((step % fine) + 0.5) / fine - 0.5, y + (step // fine + 0.5) / fine - 0.5
        hit = np.zeros(x.shape, bool)
        for corners in outlines:
            for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
                if ay != by:
                    hit ^= ((ay > v) != (by > v)) & (u < (bx - ax) * (v - ay) / (by - ay) + ax)
        total += hit
    return total / (fine * fine)


def _icon(canvas, name, centre, size, angle, colour):
    x, y = grid(canvas.shape[1], canvas.shape[0])
    reach = int(0.72 * size) + 2
    left, top = max(0, int(centre[0]) - reach), max(0, int(centre[1]) - reach)
    window = np.s_[top:int(centre[1]) + reach, left:int(centre[0]) + reach]
    cover = _cover(x[window], y[window], [turned(line, angle, size, centre) for line in ICONS[name]])
    canvas[window] = mix(canvas[window], colour, cover)


def icons(dice, level, template, asset, design, fonts):
    """Icons computed from their outlines on a cloudy ground. The strip shows the ones to pick, upright and black."""
    split = 'dev' if template == 'rows' else 'test'
    count = level['targets'] + level['others']
    chosen = dice.sample(design['sources']['ordered']['icons'][split]['assets'], count)
    spots = _spots(dice, template, count, design['tolerance']['pointPx'])
    base = np.asarray(hsl(dice.random(), 0.3, 0.84))
    canvas = base * (1 + (clouds(dice, WIDTH, HEIGHT, 1.5)[..., None] - 0.5) * 2 * level['texture'])
    for name, spot in zip(chosen, spots):
        size = 40 * (1 + dice.uniform(-level['scale'], level['scale']))
        _icon(canvas, name, spot, size, math.radians(dice.around(0, level['turn'])), hsl(dice.random(), 0.6, 0.86 * (1 - level['depth'])))
    strip = np.full((36, 12 + 38 * level['targets'], 3), 255.0)
    for i, name in enumerate(chosen[:level['targets']]):
        _icon(strip, name, (25 + 38 * i, 18), 26, 0, (20, 20, 20))
    points = [[round(x), round(y)] for x, y in spots[:level['targets']]]
    return {'canvas': image(canvas), 'prompt': image(strip)}, {'names': None, 'shown': chosen[:level['targets']], 'points': points}


def tiles(dice, level, template, asset, design, fonts):
    """Square tiles with a letter of plain strokes, on a woven ground."""
    skeleton, count = SKELETONS[asset], level['targets'] + level['others']
    chosen = _pick(dice, design['alphabet'], count, design['neverTogether']['tiles'])
    spots = _spots(dice, template, count, design['tolerance']['pointPx'])
    x, y = grid(WIDTH, HEIGHT)
    period, lean = dice.uniform(7, 11), dice.uniform(0.2, 1.3)
    a, b = x * math.cos(lean) + y * math.sin(lean), -x * math.sin(lean) + y * math.cos(lean)
    weave = np.where((np.floor(a / period) + np.floor(b / period)) % 2 == 0, 1, -1) * np.sin(math.pi * (a / period % 1))
    canvas = np.asarray(hsl(dice.random(), 0.25, 0.7)) * (1 + weave[..., None] * level['weave'])
    for char, (cx, cy) in zip(chosen, spots):
        angle, hue, dark = math.radians(dice.around(0, level['turn'])), dice.random(), dice.random() < 0.5
        u, v = (x - cx) * math.cos(angle) + (y - cy) * math.sin(angle), -(x - cx) * math.sin(angle) + (y - cy) * math.cos(angle)
        corner = np.hypot(np.maximum(np.abs(u) - 15, 0), np.maximum(np.abs(v) - 15, 0))
        ground = 0.5 + level['contrast'] / 2 * (-1 if dark else 1)
        canvas = mix(canvas, hsl(hue, 0.35, ground), smooth(6, corner))
        lines = [[((px - 0.5) * 18, (py - 0.5) * 26) for px, py in line] for line in skeleton[char]]
        near = np.maximum(np.abs(u), np.abs(v)) < 24
        ink = np.zeros(x.shape)
        ink[near] = smooth(1.9, distance(u[near], v[near], lines))
        canvas = mix(canvas, hsl(hue, 0.35, 1 - ground), ink)
    points = [[round(cx), round(cy)] for cx, cy in spots[:level['targets']]]
    return {'canvas': image(canvas)}, {'names': chosen[:level['targets']], 'points': points}


SOURCES = {'characters': characters, 'icons': icons, 'tiles': tiles}
