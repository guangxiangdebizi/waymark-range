"""What the drawing sources share: seeds, noise fields, strokes by distance, and finding fonts. Everything follows from the seed."""
import hashlib
import os
import random
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageFont

FONT_FILES = {
    'calibrib': 'calibrib.ttf', 'cambriab': 'cambriab.ttf', 'constanb': 'constanb.ttf', 'candarab': 'Candarab.ttf', 'consolab': 'consolab.ttf',
    'palab': 'palab.ttf', 'segoeuib': 'segoeuib.ttf', 'tahomabd': 'tahomabd.ttf', 'arialbd': 'arialbd.ttf', 'georgiab': 'georgiab.ttf',
    'courbd': 'courbd.ttf', 'verdanab': 'verdanab.ttf', 'msyhbd': 'msyhbd.ttc', 'msjhbd': 'msjhbd.ttc', 'YuGothB': 'YuGothB.ttc',
    'simsun': 'simsun.ttc', 'msgothic': 'msgothic.ttc',
}


class FontMissing(RuntimeError):
    pass


class Fonts:
    """The named font files of a folder. `builtin` uses the face inside Pillow for every name: that checks the program, and is no test set."""

    def __init__(self, folder=None, builtin=False):
        self.folder = Path(folder or os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts'))
        self.builtin = builtin
        self.used = {}

    @lru_cache(maxsize=256)
    def get(self, name, size):
        if self.builtin:
            self.used[name] = {'file': 'Pillow built-in face', 'sha256': None}
            return ImageFont.load_default(size)
        path = self.folder / FONT_FILES[name]
        if not path.is_file():
            raise FontMissing(f'{path} is needed to draw this set; --fonts FOLDER names another place')
        if name not in self.used:
            self.used[name] = {'file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
        return ImageFont.truetype(str(path), size)


class Dice(random.Random):
    """One seed text, two generators: `self` for choices, `self.field` for arrays of noise."""

    def __init__(self, text):
        digest = hashlib.sha256(text.encode()).digest()
        super().__init__(int.from_bytes(digest[:8], 'big'))
        self.field = np.random.Generator(np.random.PCG64(int.from_bytes(digest[8:16], 'big')))

    def around(self, middle, span):
        return self.uniform(middle - span, middle + span)

    def either(self, low, high):
        """A value of that size, to one side or the other."""
        return self.uniform(low, high) * self.choice((-1, 1))


def grid(width, height):
    y, x = np.mgrid[0:height, 0:width].astype(np.float64)
    return x + 0.5, y + 0.5


def smooth(edge, value):
    """1 inside, 0 outside, with a one-pixel ramp at the edge."""
    return np.clip(edge - value + 0.5, 0, 1)


def blur(field, sigma):
    if sigma <= 0:
        return field
    radius = max(1, int(3 * sigma))
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    for axis in (0, 1):
        pad = [(radius, radius) if a == axis else (0, 0) for a in range(field.ndim)]
        field = np.apply_along_axis(np.convolve, axis, np.pad(field, pad, mode='edge'), kernel, mode='valid')
    return field


def clouds(dice, width, height, exponent=1.8):
    """Smooth random relief from 0 to 1: noise whose spectrum falls with the frequency."""
    size = 1 << (max(width, height) - 1).bit_length()
    spectrum = np.fft.rfft2(dice.field.random((size, size)) - 0.5)
    fy, fx = np.fft.fftfreq(size)[:, None], np.fft.rfftfreq(size)[None, :]
    radius = np.hypot(fx, fy)
    radius[0, 0] = 1
    spectrum = spectrum / radius ** exponent
    spectrum[0, 0] = 0
    field = np.fft.irfft2(spectrum, s=(size, size))[:height, :width]
    low, high = field.min(), field.max()
    return (field - low) / ((high - low) or 1)


def distance(x, y, lines):
    """Distance of every point to the nearest of the open strokes."""
    best = np.full(x.shape, 1e9)
    for line in lines:
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            dx, dy = bx - ax, by - ay
            t = np.clip(((x - ax) * dx + (y - ay) * dy) / ((dx * dx + dy * dy) or 1), 0, 1)
            best = np.minimum(best, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2)
    return np.sqrt(best)


def mix(base, colour, weight):
    weight = np.asarray(weight)[..., None]
    return base * (1 - weight) + np.asarray(colour, dtype=np.float64) * weight


def hsl(hue, saturation, light):
    """An RGB triple from 0 to 255; hue in turns."""
    a = saturation * min(light, 1 - light)
    channel = lambda n: light - a * max(-1, min((n + hue * 12) % 12 - 3, 9 - (n + hue * 12) % 12, 1))
    return tuple(255 * channel(n) for n in (0, 8, 4))


def image(array):
    return Image.fromarray(np.clip(np.rint(array), 0, 255).astype(np.uint8))


def grain(dice, array, sigma):
    return array + dice.field.normal(0, sigma, array.shape[:2])[..., None] if sigma else array


def turned(points, angle, scale=1.0, centre=(0, 0)):
    c, s = np.cos(angle) * scale, np.sin(angle) * scale
    return [(centre[0] + c * x - s * y, centre[1] + s * x + c * y) for x, y in points]
