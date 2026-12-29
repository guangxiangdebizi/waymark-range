"""Draws a set once, with its truth in a file of its own: planned from seeds, without duplicates, packed and hashed."""
import hashlib
import io
import json
import platform
import zipfile
from collections import Counter
from pathlib import Path

import numpy as np
import PIL
from PIL import Image

from draw import gap, ordered, text
from draw.base import Dice, Fonts

HERE = Path(__file__).resolve().parent
KINDS = {'text': text.SOURCES, 'gap': gap.SOURCES, 'ordered': ordered.SOURCES}
SCHEMA = 'range-e5b-set/1'


def load_design(path=HERE / 'design.json'):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def file_sha(path):
    return sha(Path(path).read_bytes())


def program_sha():
    """The drawing and judging code and its design. Another program or design makes another set."""
    files = sorted([*HERE.glob('draw/*.py'), HERE / 'dataset.py', HERE / 'judge.py', HERE / 'design.json'])
    return sha(b''.join(f.name.encode() + b'\0' + f.read_bytes().replace(b'\r\n', b'\n') for f in files))


def asset_hash(images, names):
    """Of the pixels and the words of the task, so that it does not depend on how a PNG is packed."""
    digest = hashlib.sha256(canonical(names))
    for name in sorted(images):
        picture = images[name]
        digest.update(f'{name}:{picture.mode}:{picture.size}'.encode() + picture.tobytes())
    return digest.hexdigest()


def cells(design):
    for kind, sources in design['sources'].items():
        for source, spec in sources.items():
            for level, amounts in enumerate(spec['levels'], 1):
                yield kind, source, level, amounts, spec


def png(picture):
    out = io.BytesIO()
    picture.save(out, 'PNG', compress_level=1)
    return out.getvalue()


def _likeness(kind, truth):
    """What must not come twice from one source: the same word, the same gap, the same objects at the same places."""
    return canonical({key: value for key, value in truth.items() if key != 'rest'})


def samples(design, split, batch, fonts, taken=()):
    """Every sample of a split in order. A repeat is drawn again at the same level, and the row says how often that was needed."""
    hashes, seen = set(taken), set()
    for kind, source, level, amounts, spec in cells(design):
        for index in range(design['samplesPerCell'][split]):
            for redraw in range(50):
                seed = f'e5b/{batch}/{split}/{kind}/{source}/{level}/{index}/{redraw}'
                dice = Dice(seed)
                template, asset = dice.choice(spec[split]['templates']), dice.choice(spec[split]['assets'])
                images, truth = KINDS[kind][source](dice, amounts, template, asset, design, fonts)
                if kind == 'text':
                    truth = {'text': truth}
                names, start = truth.get('names'), None
                if kind == 'gap':
                    start = {'x': truth.pop('rest'), 'y': truth['y']}
                digest, like = asset_hash(images, names), (kind, source, _likeness(kind, truth))
                if digest not in hashes and like not in seen:
                    break
            else:
                raise RuntimeError(f'{kind}/{source}/{level}: 50 repeats in a row')
            hashes.add(digest)
            seen.add(like)
            shown = {'names': names} if names else {'start': start} if start else {}
            yield {
                'id': digest[:20], 'kind': kind, 'source': source, 'level': level, 'index': index, 'redraw': redraw, 'seed': seed, 'template': template, 'asset': asset,
                'asset_hash': digest, 'images': {name: f'{digest[:20]}-{name}.png' for name in images}, **shown,
            }, truth, images


def write_set(out, stream, about):
    """manifest.jsonl, truth.jsonl, assets.zip and set.json from (row, truth, images). A folder is written once."""
    out = Path(out)
    out.mkdir(parents=True)
    rows = []
    with zipfile.ZipFile(out / 'assets.zip', 'x', zipfile.ZIP_STORED) as pack, open(out / 'manifest.jsonl', 'x', encoding='utf-8', newline='\n') as listed, \
            open(out / 'truth.jsonl', 'x', encoding='utf-8', newline='\n') as answers:
        for row, truth, images in stream:
            for name, picture in images.items():
                pack.writestr(zipfile.ZipInfo(row['images'][name], (1980, 1, 1, 0, 0, 0)), png(picture))
            listed.write(json.dumps(row, ensure_ascii=False) + '\n')
            answers.write(json.dumps({'id': row['id'], 'truth': truth}, ensure_ascii=False) + '\n')
            rows.append(row)
    note = {
        'schema': SCHEMA, **about(), 'samples': len(rows), 'perKind': dict(Counter(row['kind'] for row in rows)),
        'sha256': {name: file_sha(out / name) for name in ('manifest.jsonl', 'truth.jsonl', 'assets.zip')}, 'program': program_sha(),
        'drawnWith': {'python': platform.python_version(), 'numpy': np.__version__, 'pillow': PIL.__version__, 'os': f'{platform.system()} {platform.release()}'},
    }
    (out / 'set.json').write_text(json.dumps(note, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    return note


def common(design):
    return {'study': design['study'], 'truthVersion': design['truthVersion'], 'timeoutMs': design['timeoutMs'], 'tolerance': design['tolerance']}


def make(out, split, batch, fonts=None, design=None):
    """The generated set: every source, level and sample of a split."""
    design, fonts, redrawn = design or load_design(), fonts or Fonts(), []

    def stream():
        for row, truth, images in samples(design, split, batch, fonts):
            redrawn.append(row['redraw'] > 0)
            yield row, truth, images

    return write_set(out, stream(), lambda: {
        **common(design), 'split': split, 'batch': batch, 'redrawn': sum(redrawn), 'fonts': fonts.used,
        'labels': 'The generator knows the answer. No person has labelled or checked the samples.',
    })


def lines(path):
    with open(path, encoding='utf-8') as source:
        return [json.loads(line) for line in source if line.strip()]


class Set:
    """A set as the runner sees it. The truth is not opened here; `truth()` is for the judge alone."""

    def __init__(self, folder):
        self.folder = Path(folder)
        self.note = json.loads((self.folder / 'set.json').read_text(encoding='utf-8'))
        for name in ('manifest.jsonl', 'assets.zip'):
            if file_sha(self.folder / name) != self.note['sha256'][name]:
                raise ValueError(f'{name} is not the one this set was made with')
        self.rows = lines(self.folder / 'manifest.jsonl')
        self.digest = file_sha(self.folder / 'set.json')
        self.pack = zipfile.ZipFile(self.folder / 'assets.zip')

    def images(self, row):
        """The PNG bytes of a sample, checked against its hash."""
        found = {name: self.pack.read(entry) for name, entry in row['images'].items()}
        if asset_hash({name: Image.open(io.BytesIO(data)) for name, data in found.items()}, row.get('names')) != row['asset_hash']:
            raise ValueError(f"{row['id']}: the picture is not the one of the manifest")
        return found

    def truth(self):
        path = self.folder / 'truth.jsonl'
        if file_sha(path) != self.note['sha256']['truth.jsonl']:
            raise ValueError('truth.jsonl is not the one this set was made with')
        return {row['id']: row['truth'] for row in lines(path)}
