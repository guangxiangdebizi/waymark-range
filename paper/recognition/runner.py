"""Asks one component about every sample of a frozen set, once each. The component is a black box behind lines of JSON."""
import base64
import contextlib
import json
import queue
import subprocess
import threading
import time
from pathlib import Path

from dataset import HERE, Set, canonical, file_sha, sha
from ledger import Ledger

STARTUP_S = 180


class Component:
    """A child process: one line in, one line out. It is started again after a timeout or when it has gone away."""

    def __init__(self, command):
        self.command, self.child = command, None

    def start(self):
        self.close()
        self.child = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding='utf-8')
        self.lines = queue.Queue()
        self.reader = threading.Thread(target=self._read, args=(self.child, self.lines), daemon=True)
        self.reader.start()
        reply = self._ask({'id': 'hello', 'op': 'hello'}, STARTUP_S)
        if reply is None or reply.get('error'):
            self.close()
            raise RuntimeError(f"the component does not start: {reply and reply.get('error')}")
        return reply.get('build')

    @staticmethod
    def _read(child, lines):
        for line in child.stdout:
            lines.put(line)
        lines.put(None)

    def _ask(self, request, seconds):
        """The reply with that id, {'gone': …} when the process ends, None when the time is over."""
        until = time.monotonic() + seconds
        try:
            self.child.stdin.write(json.dumps(request) + '\n')
            self.child.stdin.flush()
        except OSError:
            return {'gone': True, 'error': 'the component went away'}
        while True:
            try:
                line = self.lines.get(timeout=max(0, until - time.monotonic()))
            except queue.Empty:
                return None
            if line is None:
                return {'gone': True, 'error': 'the component went away'}
            try:
                reply = json.loads(line)
            except ValueError:
                return {'gone': True, 'error': 'the component wrote something that is not JSON'}
            if isinstance(reply, dict) and reply.get('id') == request['id']:
                return reply

    def ask(self, request, seconds):
        """(outcome, answer, milliseconds, detail) of the only question about this sample."""
        if self.child is None:
            self.start()
        began = time.perf_counter()
        reply = self._ask(request, seconds)
        ms = round((time.perf_counter() - began) * 1000, 2)
        if reply is None or reply.get('gone'):
            self.close()
        if reply is None:
            return 'timeout', None, ms, None
        if 'error' in reply:
            return 'component_error', None, ms, str(reply['error'])[:300]
        if reply.get('answer') is None:
            return 'refused', None, ms, str(reply.get('refused', 'no answer'))[:300]
        return 'answered', reply['answer'], ms, None

    def close(self):
        if self.child:
            child, self.child = self.child, None
            child.kill()
            child.wait()
            self.reader.join(5)
            with contextlib.suppress(OSError):  # What was not sent yet cannot be flushed any more.
                child.stdin.close()
            if not self.reader.is_alive():
                child.stdout.close()


def request_of(row, images):
    """All that a component is told: the kind of task, the pictures, and what a page would say beside them."""
    asked = {'id': row['id'], 'kind': row['kind'], 'images': {name: base64.b64encode(data).decode() for name, data in images.items()}}
    for key in ('names', 'start'):
        if key in row:
            asked[key] = row[key]
    return asked


def load_arms(path, places):
    """The registry with its places filled in. The unfilled command goes into the build, so a folder's name does not."""
    arms = json.loads(Path(path).read_text(encoding='utf-8'))
    fill = lambda text: text.format(**places)
    return {name: {'role': arm['role'], 'expects': arm.get('expects', {}), 'template': arm['command'], 'command': [fill(part) for part in arm['command']], 'files': [Path(fill(f)) for f in arm.get('files', [])]} for name, arm in arms.items()}


def build_of(arm, said):
    for what, wanted in arm.get('expects', {}).items():
        if (said or {}).get(what) != wanted:
            raise ValueError(f'this arm is {what} {wanted}, and the component says {(said or {}).get(what)}')
    parts = {'command': arm['template'], 'files': {f.name: file_sha(f) for f in arm['files']}, 'said': said}
    return sha(canonical(parts))[:32], parts


def harness_sha():
    return sha(b''.join((HERE / name).read_bytes().replace(b'\r\n', b'\n') for name in ('runner.py', 'ledger.py', 'judge.py')))


def freeze(folder, name, arm):
    """Fixes the component before the set: its files, versions and models. Says so when results of the set exist already."""
    held, place = Set(folder), Path(folder) / 'arms'
    component = Component(arm['command'])
    try:
        build, parts = build_of(arm, component.start())
    finally:
        component.close()
    place.mkdir(exist_ok=True)
    note = {
        'schema': 'range-e5b-frozen/1', 'arm': name, 'role': arm['role'], 'component_build': build, **parts, 'set': held.digest, 'harness': harness_sha(),
        'frozenAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'resultsOfThisSetExisted': any(place.glob('*.jsonl')),
    }
    with open(place / f'{name}.json', 'x', encoding='utf-8', newline='\n') as out:
        out.write(json.dumps(note, indent=2, ensure_ascii=False) + '\n')
    return note


def run(folder, name, arm, resume=False, log=print, stop_after=None):
    """The whole set, in the order of the sample ids. With `resume` only what was never asked; what broke off stays unknown."""
    held, place = Set(folder), Path(folder) / 'arms'
    frozen = json.loads((place / f'{name}.json').read_text(encoding='utf-8'))
    component = Component(arm['command'])
    try:
        build, _ = build_of(arm, component.start())
        for what, was, now in (('component', frozen['component_build'], build), ('set', frozen['set'], held.digest), ('harness', frozen['harness'], harness_sha())):
            if was != now:
                raise ValueError(f'the {what} is not the frozen one')
        ledger = Ledger(place / f'{name}.jsonl', build, resume)
        try:
            for done, row in enumerate(sorted(held.rows, key=lambda row: row['id']), 1):
                if ledger.asked(row['asset_hash']):
                    continue
                request = request_of(row, held.images(row))
                ledger.register(row, held.note['truthVersion'])
                ledger.seal(row, *component.ask(request, held.note['timeoutMs'] / 1000))
                if done % 100 == 0:
                    log(f'{name}: {done}/{len(held.rows)}')
                if stop_after and done >= stop_after:
                    break
        finally:
            ledger.close()
    finally:
        component.close()
