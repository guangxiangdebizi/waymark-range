"""Images with a short run of characters, by three unrelated methods: font outlines, strokes by distance, dot matrices."""
import math

import numpy as np
from PIL import Image, ImageDraw

from .base import clouds, distance, grid, hsl, image, mix, smooth
from .glyphs import MATRICES, SKELETONS

WIDTH, HEIGHT = 200, 64


def _word(dice, level, alphabet):
    return ''.join(dice.choice(alphabet) for _ in range(level['chars']))


def type_(dice, level, template, asset, design, fonts):
    """Outlines of a font file, each character placed and turned by itself, with lines and dots over them."""
    word, size = _word(dice, level, design['alphabet']), dice.randint(34, 38)
    font = fonts.get(asset, size)
    hue = dice.random()
    picture = Image.new('RGB', (WIDTH, HEIGHT), tuple(map(int, hsl(hue, 0.3, 0.95))))
    ink = tuple(map(int, hsl((hue + 0.5) % 1, 0.6, 0.28)))
    widths = [font.getlength(c) for c in word]
    step = [w * (1 - level['overlap']) + 3 for w in widths]
    x = (WIDTH - sum(step)) / 2
    for i, char in enumerate(word):
        along = (i + 0.5) / len(word) - 0.5
        base = {'level': 0, 'tilt': 14 * along, 'arch': 24 * along * along - 3}[template]
        tile = Image.new('L', (80, 80), 0)
        ImageDraw.Draw(tile).text((40, 40), char, font=font, fill=255, anchor='mm')
        tile = tile.rotate(dice.around(0, level['turn']), resample=Image.Resampling.BICUBIC)
        at = (round(x + step[i] / 2 - 40), round(HEIGHT / 2 - 40 + base + dice.around(0, level['shift'])))
        picture.paste(ink, (*at, at[0] + 80, at[1] + 80), tile)
        x += step[i]
    pen = ImageDraw.Draw(picture)
    line = tuple(map(int, hsl((hue + 0.5) % 1, 0.35, 0.5)))
    for _ in range(level['lines']):
        pen.line((dice.randint(0, 60), dice.randint(4, 60), dice.randint(130, 199), dice.randint(4, 60)), fill=line, width=1)
    for _ in range(level['dots']):
        px, py = dice.randint(0, WIDTH - 2), dice.randint(0, HEIGHT - 2)
        pen.rectangle((px, py, px + 1, py + 1), fill=line)
    return {'image': picture}, word


def stroke(dice, level, template, asset, design, fonts):
    """No outlines at all: ink where a warped plane is close to the strokes of a letter, on a cloudy ground."""
    word, skeleton = _word(dice, level, design['alphabet']), SKELETONS[asset]
    x, y = grid(WIDTH, HEIGHT)
    amount, phase = level['warp'], [dice.uniform(0, 2 * math.pi) for _ in range(4)]
    long, short = dice.uniform(46, 70), dice.uniform(30, 44)
    wx = x + amount * np.sin(2 * math.pi * y / short + phase[0])
    wy = y + amount * np.sin(2 * math.pi * x / long + phase[1])
    wide, tall = 118 / (len(word) + 0.6), dice.uniform(30, 34)
    pitch, slant = 178 / len(word), dice.uniform(-0.12, 0.12)
    lines = []
    for i, char in enumerate(word):
        along = (i + 0.5) / len(word) - 0.5
        lift = {'flat': 0, 'slope': 15 * along, 'sine': 6 * math.sin(2 * math.pi * along + phase[2])}[template]
        left, top = 11 + i * pitch + (pitch - wide) / 2, (HEIGHT - tall) / 2 + lift
        for line in skeleton[char]:
            lines.append([(left + px * wide - slant * (py - 0.5) * tall, top + py * tall) for px, py in line])
    weight = dice.uniform(1.9, 2.5)
    ink = smooth(weight, distance(wx, wy, lines))
    for _ in range(level['curves']):
        middle, swing, length, offset = dice.uniform(16, 48), dice.uniform(6, 14), dice.uniform(90, 170), dice.uniform(0, 6.3)
        ink = np.maximum(ink, smooth(0.8, np.abs(y - middle - swing * np.sin(2 * math.pi * x / length + offset))))
    dark_ground = dice.random() < 0.5
    ground = (0.2 if dark_ground else 0.85) + (clouds(dice, WIDTH, HEIGHT) - 0.5) * level['clouds'] * 0.6
    hue = dice.random()
    tint = np.asarray(hsl(hue, 0.35, 0.6)) / 255
    paint = ground + (level['contrast'] if dark_ground else -level['contrast']) * ink * 0.95
    return {'image': image(255 * np.clip(paint, 0, 1)[..., None] * (0.72 + 0.28 * tint / tint.max()))}, word


def matrix(dice, level, template, asset, design, fonts):
    """A board of round lamps read through a leaning plane; some lamps are out, and unlit ones glow a little."""
    word, letters = _word(dice, level, design['alphabet']), MATRICES[asset]
    rows = len(next(iter(letters.values())))
    columns = 6 * len(word) + 1
    x, y = grid(WIDTH, HEIGHT)
    cell = min(188 / columns, 46 / rows)
    lean = dice.either(level['lean'] * 0.6, level['lean'])
    u, v = x - WIDTH / 2, y - HEIGHT / 2
    if template == 'shear':
        u = u - lean * v
    elif template == 'keystone':
        stretch = 1 + lean * 0.9 * u / WIDTH
        u, v = u, v / stretch
    u, v = u / cell + columns / 2, v / cell + rows / 2
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    lit = np.zeros((rows + 40, columns + 40), bool)
    for n, char in enumerate(word):
        lit[20:20 + rows, 21 + 6 * n:26 + 6 * n] = letters[char]
    size = np.where(lit, 0.47, level['field']) * (1 + dice.field.uniform(-level['spread'], level['spread'], lit.shape))
    size = np.where(lit & (dice.field.random(lit.shape) < level['missing']), level['field'], size)
    shine = 1 + dice.field.uniform(-level['spread'], level['spread'], lit.shape) * 0.6
    a, b = np.clip(j + 20, 0, rows + 39), np.clip(i + 20, 0, columns + 39)
    lamp = smooth(size[a, b] * cell, np.hypot(u - i - 0.5, v - j - 0.5) * cell)
    hue = dice.random()
    board = np.ones((HEIGHT, WIDTH, 3)) * hsl(hue, 0.4, 0.14)
    lamp_colour = np.asarray(hsl((hue + dice.uniform(0.3, 0.7)) % 1, 0.8, 0.68))
    on = lit[a, b]
    strength = np.where(on, np.clip(shine[a, b], 0.5, 1.15), 0.5) * lamp
    return {'image': image(mix(board, lamp_colour, np.clip(strength, 0, 1)))}, word


SOURCES = {'type': type_, 'stroke': stroke, 'matrix': matrix}
