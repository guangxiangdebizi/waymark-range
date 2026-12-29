"""One line before the question, one after the answer. A sample is asked once; its first outcome closes it."""
import json
import os
import time
from pathlib import Path

OUTCOMES = ('answered', 'refused', 'timeout', 'component_error')


def entries(path):
    """The lines of a ledger, and how many a crash cut off. The sample of such a line stays registered without an outcome."""
    kept, torn = [], 0
    for line in Path(path).read_text(encoding='utf-8').split('\n'):
        try:
            if line.strip():
                kept.append(json.loads(line))
        except ValueError:
            torn += 1
    return kept, torn


class Sealed(RuntimeError):
    """This sample has been asked already."""


class Ledger:
    def __init__(self, path, build, resume=False):
        self.path, self.build = Path(path), build
        self.open_, self.sealed, self.torn = {}, {}, False
        if resume:
            self._read()
        self.file = open(self.path, 'a' if resume else 'x', encoding='utf-8', newline='\n')
        if self.torn:
            self.file.write('\n')

    def _read(self):
        if not self.path.exists():
            return
        self.torn = not self.path.read_bytes().endswith(b'\n')
        for row in entries(self.path)[0]:
            if row['component_build'] != self.build:
                raise ValueError('this ledger belongs to another build of the component')
            (self.open_ if row['event'] == 'registered' else self.sealed)[row['asset_hash']] = row

    def asked(self, asset_hash):
        return asset_hash in self.open_

    def _write(self, row, sync):
        self.file.write(json.dumps(row, ensure_ascii=False) + '\n')
        self.file.flush()
        if sync:
            os.fsync(self.file.fileno())

    def register(self, row, truth_version):
        """On the disk before the component sees anything."""
        if self.asked(row['asset_hash']):
            raise Sealed(f"{row['id']} has been asked already; there is no second attempt")
        entry = {
            'event': 'registered', 'id': row['id'], 'source': row['source'], 'family': row['kind'], 'asset_hash': row['asset_hash'], 'seed': row['seed'],
            'truth_version': truth_version, 'component_build': self.build, 'attempt': 1, 'at': time.time(),
        }
        self._write(entry, sync=True)
        self.open_[row['asset_hash']] = entry

    def seal(self, row, outcome, answer=None, ms=None, detail=None):
        key = row['asset_hash']
        if key not in self.open_:
            raise Sealed(f"{row['id']} was not registered")
        if key in self.sealed:
            raise Sealed(f"{row['id']} is closed; a second answer does not count")
        if outcome not in OUTCOMES:
            raise ValueError(outcome)
        entry = {'event': 'sealed', 'id': row['id'], 'asset_hash': key, 'component_build': self.build, 'attempt': 1, 'outcome': outcome, 'answer': answer, 'ms': ms, 'detail': detail, 'at': time.time()}
        self._write(entry, sync=False)
        self.sealed[key] = entry

    def close(self):
        os.fsync(self.file.fileno())
        self.file.close()
