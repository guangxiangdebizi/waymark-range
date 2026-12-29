"""Public pictures with independent labels, each as a set of its own. They are never pooled with the generated samples."""
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

from dataset import asset_hash, common, file_sha, load_design, write_set
from draw.base import Dice


def _row(kind, source, index, seed, images, names=None):
    digest = asset_hash(images, names)
    row = {'id': digest[:20], 'kind': kind, 'source': source, 'level': None, 'index': index, 'seed': seed, 'asset_hash': digest,
           'images': {name: f'{digest[:20]}-{name}.png' for name in images}}
    return {**row, 'names': names} if names else row


def digit_picture(values):
    """An 8x8 field of ink from 0 to 16 as dark ink on white: enlarged five times, with a margin."""
    field = Image.fromarray(np.rint(255 - np.asarray(values, dtype=np.float64).reshape(8, 8) * 255 / 16).astype(np.uint8))
    page = Image.new('L', (64, 64), 255)
    page.paste(field.resize((40, 40), Image.Resampling.BICUBIC), (12, 12))
    return page.convert('RGB')


def make_digits(data, out, design=None):
    """UCI Optical Recognition of Handwritten Digits, the official test part: single characters, not strings."""
    design, flow = design or load_design(), {'rows': 0, 'duplicates': 0}

    def stream():
        seen = set()
        with open(data, encoding='ascii') as source:
            for index, values in enumerate(csv.reader(source)):
                values = [int(v) for v in values]
                if len(values) != 65 or not all(0 <= v <= 16 for v in values[:64]) or not 0 <= values[64] <= 9:
                    raise ValueError(f'line {index + 1} is not a digit of this data')
                flow['rows'] += 1
                key = bytes(values[:64])
                if key in seen:
                    flow['duplicates'] += 1
                    continue
                seen.add(key)
                images = {'image': digit_picture(values[:64])}
                yield _row('text', 'uci-optdigits', index, f'optdigits.tes:{index + 1}', images), {'text': str(values[64])}, images

    return write_set(out, stream(), lambda: {
        **common(design), 'split': 'external', 'batch': 'uci-optdigits-test', 'source': {'file': Path(data).name, 'sha256': file_sha(data), 'doi': '10.24432/C50P49', 'licence': 'CC BY 4.0'}, 'flow': flow,
        'labels': 'Labels of the data set. One character each: not a rate for whole strings.',
    })


def describe(thing):
    return f"{thing['size']} {thing['color']} {thing['material']} {thing['shape']}"


def scene_task(scene, reach, count=3):
    """Objects of a scene that one description names and that stand free of all others, in an order drawn from the file name; or None."""
    things = [(describe(thing), thing['pixel_coords'][:2]) for thing in scene['objects']]
    free = [(name, at) for i, (name, at) in enumerate(things)
            if [n for n, _ in things].count(name) == 1 and all(np.hypot(at[0] - x, at[1] - y) >= 2 * reach + 2 for j, (_, (x, y)) in enumerate(things) if j != i)]
    if len(free) < count:
        return None
    chosen = Dice(f"clevr/{scene['image_filename']}").sample(free, count)
    return [name for name, _ in chosen], [list(map(int, at)) for _, at in chosen]


def make_scenes(scenes, images_folder, out, batch, design=None):
    """CLEVR: click three named objects in order. The task is derived here from the scene graphs; CLEVR has none like it."""
    design, flow = design or load_design(), {'scenes': 0, 'without three free objects': 0, 'duplicates': 0}
    graph = json.loads(Path(scenes).read_text(encoding='utf-8'))

    def stream():
        seen = set()
        for index, scene in enumerate(graph['scenes']):
            flow['scenes'] += 1
            path = Path(images_folder) / scene['image_filename']
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            if digest in seen:
                flow['duplicates'] += 1
                continue
            seen.add(digest)
            task = scene_task(scene, design['tolerance']['pointPx'])
            if task is None:
                flow['without three free objects'] += 1
                continue
            images = {'canvas': Image.open(path).convert('RGB')}
            yield _row('ordered', 'clevr', index, scene['image_filename'], images, task[0]), {'names': task[0], 'points': task[1]}, images

    return write_set(out, stream(), lambda: {
        **common(design), 'split': 'external', 'batch': f'clevr-{batch}', 'source': {'file': Path(scenes).name, 'sha256': file_sha(scenes), 'info': graph.get('info'), 'licence': 'CC BY 4.0'}, 'flow': flow,
        'labels': 'Positions from the scene graphs of CLEVR; the ordered task is derived here.',
    })
