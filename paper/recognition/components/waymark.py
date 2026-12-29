"""Waymark's local recognisers behind the line protocol of this harness: its own worker process, asked as Waymark asks it.

The worker is python/ocr_worker.py of a Waymark checkout, unchanged. What is done here is what src/challenge/localSolvers.ts
and DdddOcrWorker.ts do around it, with the pictures of a sample in place of the browser's captures:

text      one picture to the worker's classification; white space removed; an empty text goes to a person.
gap       `slide_match` with the piece and the background as captured from the page. A capture shows what is on the screen,
          so the background has the piece on it, at rest. target[0] is taken for the left edge of the gap (`gapX = target[0]`).
          `reveal`, which compares pictures from before and after a press, has nothing to compare: a still picture does not change.
ordered   `click_plan` with the first and the last capture. Names of the page go in as `tokens`. Without names the prompt is a white
          block above the picture and as wide, as an element of a page is, with the icons at its left end.

--gap corrected changes two things for the gap and nothing else: the search begins to the right of the resting piece, and half
the width of the piece is taken off target[0], because ddddocr 1.6 returns the middle of the match there.
"""
import argparse
import base64
import hashlib
import importlib.metadata
import importlib.util
import io
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image

# The 1x1 picture Waymark warms its model with.
WARM = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='


class Worker:
    def __init__(self, root):
        self.child = subprocess.Popen([sys.executable, str(root / 'python/ocr_worker.py')], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding='utf-8')
        self.count = 0

    def ask(self, **payload):
        self.count += 1
        self.child.stdin.write(json.dumps({'id': str(self.count), **payload}) + '\n')
        self.child.stdin.flush()
        reply = json.loads(self.child.stdout.readline() or '{"error": "the worker went away"}')
        if reply.get('error'):
            raise RuntimeError(reply['error'])
        return reply


def b64(picture):
    out = io.BytesIO()
    picture.convert('RGB').save(out, 'PNG')
    return base64.b64encode(out.getvalue()).decode()


def picture(data):
    return Image.open(io.BytesIO(base64.b64decode(data)))


def text(worker, sample, corrected):
    answer = ''.join(worker.ask(image=sample['images']['image'])['text'].split())
    return {'answer': answer} if answer else {'refused': 'OCR returned an empty answer'}


def gap(worker, sample, corrected):
    page, piece, at = picture(sample['images']['background']).convert('RGB'), picture(sample['images']['piece']), sample['start']
    page.paste(piece, (at['x'], at['y']), piece)
    shown = page.crop((at['x'], at['y'], at['x'] + piece.width, at['y'] + piece.height))
    left = at['x'] + piece.width if corrected else 0
    target = worker.ask(op='slide_match', piece=b64(shown), background=b64(page.crop((left, 0, page.width, page.height)))).get('target')
    if not target:
        return {'refused': 'Could not locate the slider gap, before or while holding the handle'}
    return {'answer': left + target[0] - piece.width // 2 if corrected else target[0]}


def ordered(worker, sample, corrected):
    canvas, names, strip = picture(sample['images']['canvas']).convert('RGB'), sample.get('names'), None
    if names:
        shown, top = canvas, 0
    else:
        icons = picture(sample['images']['prompt']).convert('RGB')
        strip = Image.new('RGB', (max(canvas.width, icons.width), icons.height + 12), 'white')
        strip.paste(icons, (0, 6))
        top = strip.height
        shown = Image.new('RGB', (strip.width, top + canvas.height), 'white')
        shown.paste(strip, (0, 0))
        shown.paste(canvas, (0, top))
    frame = b64(shown)
    plan = worker.ask(op='click_plan', frames=[frame, frame], times=[0, 1500], canvas={'x': 0, 'y': top, 'w': canvas.width, 'h': canvas.height},
                      prompt=strip and {'x': 0, 'y': 0, 'w': strip.width, 'h': strip.height}, tokens=names or [])
    if not plan['points']:
        return {'refused': f"Ordered-click plan failed: {plan.get('reason', 'no targets')}"}
    return {'answer': [[point['x'], point['y'] - top] for point in plan['points']]}


def build(root, corrected):
    folder = Path(importlib.util.find_spec('ddddocr').origin).parent
    git = subprocess.run(['git', '-C', str(root), 'rev-parse', 'HEAD'], capture_output=True, encoding='utf-8')
    versions = {}
    for name in ('ddddocr', 'onnxruntime', 'opencv-python', 'opencv-python-headless', 'numpy', 'pillow'):
        try:
            versions[name] = importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            pass
    return {
        'waymark': json.loads((root / 'package.json').read_text(encoding='utf-8'))['version'], 'commit': git.stdout.strip() or None, 'gap': 'corrected' if corrected else 'as shipped',
        'python': sys.version.split()[0], 'packages': versions, 'models': {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(folder.glob('*.onnx'))},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--waymark', type=Path, required=True)
    parser.add_argument('--gap', choices=('as-shipped', 'corrected'), default='as-shipped')
    options = parser.parse_args()
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    corrected, worker = options.gap == 'corrected', Worker(options.waymark.resolve())
    for line in sys.stdin:
        sample = json.loads(line)
        try:
            if sample.get('op') == 'hello':
                # Waymark loads the text model at its start and the rest while the pointer travels.
                worker.ask(warm=True, image=WARM)
                worker.ask(op='prepare', kind='click_sequence')
                reply = {'build': build(options.waymark.resolve(), corrected)}
            else:
                reply = {'text': text, 'gap': gap, 'ordered': ordered}[sample['kind']](worker, sample, corrected)
        except Exception as error:
            reply = {'error': str(error)[:300]}
        print(json.dumps({'id': sample.get('id'), **reply}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
