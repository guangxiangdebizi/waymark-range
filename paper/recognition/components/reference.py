"""A plain reference to read the other numbers against: thresholds, outlines and template matching, no trained model.

text      colour distance from the ground, Otsu threshold, runs of columns, nearest letter of the face inside Pillow.
gap       the outline of the piece moved along its row over the edges of the background.
ordered   every asked shape, turned and scaled, matched against the colour distance; the best free place wins.
"""
import argparse
import base64
import hashlib
import io
import json
import math
import sys
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

LETTERS = 'ACDEFGHJKLMNPQRTUVWXY34679'
FONT = None


def picture(data):
    return Image.open(io.BytesIO(base64.b64decode(data)))


def contrast(image):
    """How far each pixel is from the colour of the ground, 0 to 255."""
    pixels = cv2.GaussianBlur(np.asarray(image.convert('RGB')).astype(np.float32), (3, 3), 0)
    far = np.abs(pixels - np.median(pixels.reshape(-1, 3), axis=0)).max(axis=2)
    return np.clip(far * 255 / max(far.max(), 1), 0, 255).astype(np.uint8)


def trimmed(mask):
    ys, xs = np.nonzero(mask)
    return mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1] if len(xs) else mask


def vector(mask):
    small = cv2.resize(trimmed(mask), (20, 28), interpolation=cv2.INTER_AREA).astype(np.float32).ravel()
    small -= small.mean()
    return small / (np.linalg.norm(small) or 1)


@lru_cache(maxsize=256)
def drawn(char, size=48):
    """A character as white on black. Letters come from the face inside Pillow, others from --font."""
    if char.isascii():
        font = ImageFont.load_default(size)
    elif FONT:
        font = ImageFont.truetype(FONT, size)
    else:
        raise LookupError('no font for this character')
    tile = Image.new('L', (2 * size, 2 * size), 0)
    ImageDraw.Draw(tile).text((size, size), char, font=font, fill=255, anchor='mm', stroke_width=1)
    return np.asarray(tile)


def turned(mask, angle, scale=1.0):
    h, w = mask.shape
    reach = int(math.hypot(h, w) * scale) + 2
    move = cv2.getRotationMatrix2D((w / 2, h / 2), angle, scale)
    move[:, 2] += (reach / 2 - w / 2, reach / 2 - h / 2)
    return trimmed(cv2.warpAffine(mask, move, (reach, reach)))


@lru_cache(maxsize=1)
def letters():
    return [(char, vector(turned(drawn(char), angle))) for char in LETTERS for angle in (-12, 0, 12)]


def text(sample):
    far = cv2.medianBlur(contrast(picture(sample['images']['image'])), 3)
    _, ink = cv2.threshold(far, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    count, label, stats, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)))
    ink = np.where(np.isin(label, [i for i in range(1, count) if stats[i][4] >= 40]), 255, 0).astype(np.uint8)
    full = np.concatenate([[False], (ink > 0).any(axis=0), [False]])
    edges = np.flatnonzero(full[1:] != full[:-1])
    runs = [(a, b) for a, b in zip(edges[::2], edges[1::2]) if b - a >= 4]
    if not runs:
        return {'refused': 'no ink found'}
    rows = np.flatnonzero((ink > 0).any(axis=1))
    usual, answer = max(10, 0.85 * (rows[-1] - rows[0] + 1)), ''
    for a, b in runs:
        parts = max(1, round((b - a) / usual))
        for part in np.array_split(ink[:, a:b], parts, axis=1):
            if part.any():
                seen = vector(part)
                answer += max(letters(), key=lambda known: float(known[1] @ seen))[0]
    return {'answer': answer}


def gap(sample):
    page, piece, at = np.asarray(picture(sample['images']['background']).convert('L')).astype(np.float32), picture(sample['images']['piece']), sample['start']
    edges = cv2.GaussianBlur(np.hypot(cv2.Sobel(page, cv2.CV_32F, 1, 0), cv2.Sobel(page, cv2.CV_32F, 0, 1)), (3, 3), 0)
    mask = np.pad((np.asarray(piece.getchannel('A')) > 127).astype(np.uint8), 2)
    outline = cv2.GaussianBlur(cv2.morphologyEx(mask, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).astype(np.float32), (3, 3), 0)
    left, top = at['x'] + piece.width, at['y'] - 2
    band = np.pad(edges, 2)[top + 2:top + 2 + mask.shape[0], left:]
    fit = cv2.matchTemplate(band, outline, cv2.TM_CCOEFF_NORMED)
    return {'answer': int(left + fit.argmax())}


def wanted(sample):
    if sample.get('names'):
        return [trimmed(drawn(name)) for name in sample['names'] if len(name) == 1]
    strip = 255 - np.asarray(picture(sample['images']['prompt']).convert('L'))
    full = np.concatenate([[False], (strip > 100).any(axis=0), [False]])
    edges, found = np.flatnonzero(full[1:] != full[:-1]), []
    for a, b in zip(edges[::2], edges[1::2]):
        if found and a - found[-1][1] < 4:
            found[-1][1] = b
        else:
            found.append([a, b])
    return [trimmed(strip[:, a:b]) for a, b in found]


def ordered(sample):
    far, taken, answer = contrast(picture(sample['images']['canvas'])).astype(np.float32), [], []
    shapes = wanted(sample)
    if not shapes or len(shapes) != len(sample.get('names') or shapes):
        return {'refused': 'the names are not single characters'}
    for shape in shapes:
        best = (-1.0, None)
        for size in (26, 32, 38):
            for angle in range(-36, 37, 12):
                small = cv2.GaussianBlur(turned(shape, angle, size / max(shape.shape)), (3, 3), 0).astype(np.float32)
                fit = np.abs(cv2.matchTemplate(far, np.pad(small, 3), cv2.TM_CCOEFF_NORMED))
                h, w = small.shape[0] + 6, small.shape[1] + 6
                for x, y in taken:
                    cv2.circle(fit, (round(x - w / 2), round(y - h / 2)), 24, 0, -1)
                _, value, _, at = cv2.minMaxLoc(fit)
                if value > best[0]:
                    best = (value, (at[0] + w / 2, at[1] + h / 2))
        taken.append(best[1])
        answer.append(list(best[1]))
    return {'answer': answer}


def main():
    global FONT
    parser = argparse.ArgumentParser()
    parser.add_argument('--font', type=Path, help='for characters outside ASCII; not one of the fonts of the test set')
    options = parser.parse_args()
    FONT = str(options.font) if options.font and options.font.is_file() else None
    cv2.setNumThreads(1)
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    for line in sys.stdin:
        sample = json.loads(line)
        try:
            if sample.get('op') == 'hello':
                letters()
                font = Path(FONT) if FONT else None
                reply = {'build': {'python': sys.version.split()[0], 'opencv': cv2.__version__, 'numpy': np.__version__, 'font': font and {'file': font.name, 'sha256': hashlib.sha256(font.read_bytes()).hexdigest()}}}
            else:
                reply = {'text': text, 'gap': gap, 'ordered': ordered}[sample['kind']](sample)
        except LookupError as error:
            reply = {'refused': str(error)}
        except Exception as error:
            reply = {'error': f'{type(error).__name__}: {error}'[:300]}
        print(json.dumps({'id': sample.get('id'), **reply}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
