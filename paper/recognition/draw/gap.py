"""A picture with one piece cut out, and the piece. Three unrelated methods: painted shapes, computed relief, a mosaic of cells."""
import math

import numpy as np
from PIL import Image, ImageDraw

from .base import blur, clouds, grain, grid, hsl, image, mix, smooth


def _place(dice, width, height, side):
    """The gap lies to the right of where the piece rests, so that the two never overlap."""
    x, y = dice.randint(side + 24, width - side - 10), dice.randint(8, height - side - 8)
    return x, y, dice.randint(0, 6)


def _cut(picture, mask, x, y, side, fill, rim, rim_width, feather, drift, dice, sigma):
    """The gap with its rim in the picture, and the piece as an image with transparent surroundings."""
    height, width = picture.shape[:2]
    whole = np.zeros((height, width))
    whole[y:y + side, x:x + side] = mask
    soft = blur(whole, feather) if feather else whole
    holed = picture * (1 - soft[..., None]) + fill * soft[..., None]
    if rim:
        inner = np.clip(blur(whole, rim_width) * 2, 0, 1) * (1 - np.clip(blur(whole, rim_width) * 2 - 1, 0, 1))
        holed = mix(holed, (245, 245, 245), rim * 0.8 * inner)
    piece = picture[y:y + side, x:x + side] * (1 + dice.uniform(-drift, drift))
    own = np.pad(mask, 3)
    edge = np.clip(blur(own, 0.8) * 2, 0, 1) * (1 - np.clip(blur(own, 0.8) * 2 - 1, 0, 1))
    piece = mix(piece, (250, 250, 250), 0.75 * edge[3:-3, 3:-3] * mask)
    holed, piece = grain(dice, holed, sigma), grain(dice, piece, sigma)
    alpha = np.rint(mask * 255).astype(np.uint8)
    return {'background': image(holed), 'piece': Image.fromarray(np.dstack([np.asarray(image(piece)), alpha]))}


POLYGONS = {
    'hexagon': [(0.25, 0.04), (0.75, 0.04), (0.98, 0.5), (0.75, 0.96), (0.25, 0.96), (0.02, 0.5)],
    'shield': [(0.06, 0.06), (0.94, 0.06), (0.94, 0.55), (0.5, 0.97), (0.06, 0.55)],
    'trapezoid': [(0.24, 0.08), (0.76, 0.08), (0.98, 0.92), (0.02, 0.92)],
    'square': [(0.05, 0.05), (0.95, 0.05), (0.95, 0.95), (0.05, 0.95)],
    'octagon': [(0.3, 0.03), (0.7, 0.03), (0.97, 0.3), (0.97, 0.7), (0.7, 0.97), (0.3, 0.97), (0.03, 0.7), (0.03, 0.3)],
}


def shapes(dice, level, template, asset, design, fonts):
    """Flat shapes painted one over the other; the gap is a darkened polygon."""
    width, height, side = 300, 160, 46
    hue = dice.random()
    top, bottom = np.asarray(hsl(hue, 0.5, 0.86)), np.asarray(hsl((hue + 0.1) % 1, 0.45, 0.62))
    ramp = np.linspace(0, 1, height)[:, None, None]
    picture = image(np.broadcast_to(top * (1 - ramp) + bottom * ramp, (height, width, 3)))
    pen = ImageDraw.Draw(picture)
    colour = lambda: tuple(map(int, hsl((hue + dice.uniform(-0.25, 0.25)) % 1, dice.uniform(0.3, 0.6), dice.uniform(0.35, 0.75))))
    for n in range(level['marks']):
        x, y, s = dice.randint(-10, width), dice.randint(0, height), dice.randint(10, 44)
        if template == 'bubbles':
            pen.ellipse((x - s / 2, y - s / 2, x + s / 2, y + s / 2), fill=colour())
        elif template == 'blocks':
            pen.rectangle((x, y - s, x + s * dice.uniform(0.3, 0.8), y + s), fill=colour())
        else:
            rise = height * (0.25 + 0.7 * n / level['marks'])
            pen.polygon([(x - s * 1.6, rise + s), (x, rise - s * 0.7), (x + s * 1.4, rise + s)], fill=colour())
    x, y, rest = _place(dice, width, height, side)
    big = Image.new('L', (side * 8, side * 8), 0)
    ImageDraw.Draw(big).polygon([(px * side * 8, py * side * 8) for px, py in POLYGONS[asset]], fill=255)
    mask = np.asarray(big.resize((side, side), Image.Resampling.BOX)) / 255
    flat = np.asarray(picture, dtype=np.float64)
    fill = flat * (1 - level['shade'])
    return _cut(flat, mask, x, y, side, fill, level['rim'], 0.8, 0, level['drift'], dice, level['grain']), {'x': x, 'y': y, 'rest': rest}


def relief(dice, level, template, asset, design, fonts):
    """A computed landscape; the gap is a wavy blob washed out towards white, with a soft edge."""
    width, height, side = 320, 180, 50
    land = clouds(dice, width, height, level['detail'])
    if template == 'ridges':
        land = 1 - np.abs(2 * land - 1)
    slope_y, slope_x = np.gradient(land * 60)
    light = np.clip(0.75 + 0.5 * (slope_x + slope_y), 0.35, 1.2)
    steps = land if template == 'clouds' else np.floor(land * 9) / 9
    low, high = np.asarray(hsl(dice.random(), 0.45, 0.32)), np.asarray(hsl(dice.random(), 0.5, 0.72))
    picture = (low + (high - low) * steps[..., None]) * light[..., None]
    if template == 'contours':
        edge = np.abs(land * 9 - np.rint(land * 9)) / (np.hypot(*np.gradient(land * 9)) + 1e-6)
        picture = mix(picture, (40, 40, 40), 0.5 * smooth(0.5, edge))
    x, y, rest = _place(dice, width, height, side)
    u, v = grid(side, side)
    angle, radius = np.arctan2(v - side / 2, u - side / 2), np.hypot(v - side / 2, u - side / 2)
    waves, turn = int(asset[-1]), dice.uniform(0, 2 * math.pi)
    wall = side * (0.4 + 0.06 * np.cos(waves * angle + turn) + 0.025 * np.cos((waves + 2) * angle - turn))
    mask = smooth(wall, radius)
    fill = picture + (235 - picture) * level['shade']
    return _cut(picture, mask, x, y, side, fill, level['rim'], 1.1, level['feather'], 0, dice, level['grain']), {'x': x, 'y': y, 'rest': rest}


def _inside(u, v, corners):
    """Even-odd rule on sub-sampled points, averaged to coverage."""
    hit = np.zeros(u.shape, bool)
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        cross = (ay > v) != (by > v)
        with np.errstate(divide='ignore', invalid='ignore'):
            hit ^= cross & (u < (bx - ax) * (v - ay) / ((by - ay) or 1e-9) + ax)
    return hit


def _star(points, inner):
    return [(0.5 + r * math.sin(math.pi * i / points), 0.52 - r * math.cos(math.pi * i / points)) for i in range(2 * points) for r in [0.5 if i % 2 == 0 else inner]]


CUTS = {
    'star': _star(5, 0.27),
    'plus': [(0.32, 0.02), (0.68, 0.02), (0.68, 0.32), (0.98, 0.32), (0.98, 0.68), (0.68, 0.68), (0.68, 0.98), (0.32, 0.98), (0.32, 0.68), (0.02, 0.68), (0.02, 0.32), (0.32, 0.32)],
    'arrowhead': [(0.02, 0.05), (0.98, 0.5), (0.02, 0.95), (0.28, 0.5)],
    'diamond': [(0.5, 0.02), (0.98, 0.5), (0.5, 0.98), (0.02, 0.5)],
}


def mosaic(dice, level, template, asset, design, fonts):
    """Cells around scattered points with joints between them; in the gap every cell has another hue."""
    width, height, side = 288, 168, 48
    x, y = grid(width, height)
    if template == 'bricks':
        tall = math.sqrt(width * height / level['cells'] / 2)
        row = np.floor(y / tall)
        across = x / (2 * tall) + 0.5 * (row % 2)
        name = (row * 97 + np.floor(across)).astype(int) % 997
        joint = np.minimum(np.minimum(y % tall, tall - y % tall), np.minimum(across % 1, 1 - across % 1) * 2 * tall)
    elif template == 'triangles':
        s = math.sqrt(width * height / level['cells'] * 2)
        lean = dice.uniform(0, math.pi)
        a = [(x * math.cos(lean + k * math.pi / 3) + y * math.sin(lean + k * math.pi / 3)) / s * 1.2 for k in range(3)]
        name = sum(np.floor(p).astype(int) * m for p, m in zip(a, (31, 173, 409))) % 997
        joint = np.min([np.minimum(p % 1, 1 - p % 1) for p in a], axis=0) * s / 1.2
    else:
        sites = dice.field.random((level['cells'], 2)) * (width, height)
        far = np.hypot(x[..., None] - sites[:, 0], y[..., None] - sites[:, 1])
        order = np.partition(far, 1, axis=2)
        name, joint = far.argmin(axis=2), (order[..., 1] - order[..., 0]) / 2
    hue = dice.random()
    table = np.asarray([hsl((hue + dice.uniform(-0.12, 0.12)) % 1, dice.uniform(0.3, 0.65), dice.uniform(0.4, 0.75)) for _ in range(997)])
    swapped = np.asarray([hsl((hue + 0.5 + dice.uniform(-0.12, 0.12)) % 1, 0.4, dice.uniform(0.25, 0.45)) for _ in range(997)])
    paint = lambda colours: mix(colours[name], (225, 222, 215), smooth(level['joint'], joint))
    gx, gy, rest = _place(dice, width, height, side)
    fine = 6
    u, v = grid(side * fine, side * fine)
    mask = _inside(u / (side * fine), v / (side * fine), CUTS[asset]).reshape(side, fine, side, fine).mean(axis=(1, 3))
    picture = paint(table)
    fill = picture * (1 - level['shade']) + paint(swapped) * level['shade']
    return _cut(picture, mask, gx, gy, side, fill, level['rim'], 0.9, 0, 0, dice, level['grain']), {'x': gx, 'y': gy, 'rest': rest}


SOURCES = {'shapes': shapes, 'relief': relief, 'mosaic': mosaic}
