"""Counts over the whole frozen set. What a component refused, let run out or broke on stays in the denominator."""
import csv
import json
import math
from pathlib import Path

from dataset import Set, file_sha
from judge import right
from ledger import OUTCOMES, entries

Z = 1.959964
MISSED = ('wrong', *OUTCOMES[1:])


def wilson(hits, n):
    if not n:
        return None, None
    p, d = hits / n, 1 + Z * Z / n
    middle, half = (p + Z * Z / (2 * n)) / d, Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n)) / d
    return middle - half if hits else 0.0, middle + half if hits < n else 1.0


def sign_test(a, b):
    """Two-sided exact test on the samples that only one of two components got right."""
    n = a + b
    return min(1.0, 2 * sum(math.comb(n, k) for k in range(min(a, b) + 1)) / 2 ** n) if n else 1.0


def quantile(values, q):
    values = sorted(values)
    if not values:
        return None
    at = q * (len(values) - 1)
    low = math.floor(at)
    return values[low] + (values[min(low + 1, len(values) - 1)] - values[low]) * (at - low)


def outcomes(rows, truth, ledger, tolerance):
    """Per sample: right, wrong, refused, timeout, component_error, or unknown when no first outcome was kept."""
    sealed, build = {}, None
    registered = set()
    for entry in ledger:
        key = entry['asset_hash']
        if build not in (None, entry['component_build']) or entry['attempt'] != 1:
            raise ValueError('a ledger holds first answers of one build')
        build = entry['component_build']
        if entry['event'] == 'registered':
            if key in registered:
                raise ValueError(f"{entry['id']} was registered twice")
            registered.add(key)
        elif key in sealed or key not in registered:
            raise ValueError(f"{entry['id']} was closed twice or never registered")
        else:
            sealed[key] = entry
    strange = registered - {row['asset_hash'] for row in rows}
    if strange:
        raise ValueError('the ledger has samples that are not in the set')
    found = []
    for row in rows:
        entry = sealed.get(row['asset_hash'])
        said = 'unknown' if entry is None else entry['outcome']
        if said == 'answered':
            said = 'right' if right(row['kind'], truth[row['id']], entry['answer'], tolerance) else 'wrong'
        found.append({**{k: row[k] for k in ('id', 'kind', 'source', 'level')}, 'said': said, 'ms': entry and entry['ms'], 'answer': entry and entry['answer']})
    return found


def tally(found):
    n, count = len(found), lambda what: sum(row['said'] == what for row in found)
    hits, unknown, times = count('right'), count('unknown'), [row['ms'] for row in found if row['ms'] is not None]
    low, high = wilson(hits, n)
    return {
        'n': n, 'right': hits, **{what: count(what) for what in MISSED}, 'unknown': unknown, 'left_to_a_person': sum(count(what) for what in OUTCOMES[1:]),
        'rate': hits / n if n else None, 'low95': low, 'high95': high, 'if_unknown_wrong': hits / n if n else None, 'if_unknown_right': (hits + unknown) / n if n else None,
        'high95_if_unknown_right': wilson(hits + unknown, n)[1], 'ms_p50': quantile(times, 0.5), 'ms_p90': quantile(times, 0.9), 'ms_mean': sum(times) / len(times) if times else None,
    }


def slices(found):
    """All of a kind, by source, by level, each source left out in turn, and every cell."""
    for kind in dict.fromkeys(row['kind'] for row in found):
        own = [row for row in found if row['kind'] == kind]
        sources, levels = list(dict.fromkeys(row['source'] for row in own)), sorted({row['level'] for row in own if row['level'] is not None})
        yield kind, 'all', '', own
        for source in sources:
            yield kind, 'source', source, [row for row in own if row['source'] == source]
        for level in levels:
            yield kind, 'level', f'L{level}', [row for row in own if row['level'] == level]
        for source in sources if len(sources) > 1 else []:
            yield kind, 'without source', source, [row for row in own if row['source'] != source]
        for source in sources if levels else []:
            for level in levels:
                yield kind, 'cell', f'{source} L{level}', [row for row in own if row['source'] == source and row['level'] == level]


def compare(first, second):
    """The same samples under two components; samples unknown under either are left out and counted."""
    pairs = [(a['said'], b['said'], a['kind']) for a, b in zip(first, second)]
    table = []
    for kind in dict.fromkeys(kind for _, _, kind in pairs):
        own = [(a, b) for a, b, k in pairs if k == kind]
        known = [(a == 'right', b == 'right') for a, b in own if 'unknown' not in (a, b)]
        only_a, only_b = known.count((True, False)), known.count((False, True))
        table.append({'kind': kind, 'n': len(known), 'unknown': len(own) - len(known), 'both': known.count((True, True)), 'only_first': only_a, 'only_second': only_b, 'neither': known.count((False, False)),
                      'difference': (only_b - only_a) / len(known) if known else None, 'p_sign': sign_test(only_a, only_b)})
    return table


def offsets(found, truth):
    """Gaps only: how far the answers lie to the right (+) or left (-) of the true edge."""
    misses = [row['answer'] - truth[row['id']]['x'] for row in found if row['kind'] == 'gap' and isinstance(row['answer'], (int, float))]
    return {'answers': len(misses), 'p10': quantile(misses, 0.1), 'p50': quantile(misses, 0.5), 'p90': quantile(misses, 0.9)} if misses else None


def read(folder):
    held = Set(folder)
    truth, arms = held.truth(), {}
    for note in sorted((Path(folder) / 'arms').glob('*.json')):
        frozen, path = json.loads(note.read_text(encoding='utf-8')), note.with_suffix('.jsonl')
        if frozen['set'] != held.digest:
            raise ValueError(f'{note.name} was frozen for another set')
        ledger, torn = entries(path) if path.exists() else ([], 0)
        if any(entry['component_build'] != frozen['component_build'] for entry in ledger):
            raise ValueError(f'{path.name} is not of the frozen build')
        found = outcomes(held.rows, truth, ledger, held.note['tolerance'])
        arms[frozen['arm']] = {'frozen': frozen, 'found': found, 'ledger': file_sha(path) if path.exists() else None, 'torn': torn, 'offsets': offsets(found, truth)}
    return held, arms


def summarise(folder):
    held, arms = read(folder)
    names = list(arms)
    return {
        'schema': 'range-e5b-summary/1', 'scope': 'Local recognition of pictures made for this measurement. Not an estimate of how often any site would be passed.',
        'set': {**held.note, 'digest': held.digest},
        'arms': {name: {'role': arm['frozen']['role'], 'component_build': arm['frozen']['component_build'], 'harness': arm['frozen']['harness'], 'frozenAt': arm['frozen']['frozenAt'], 'resultsOfThisSetExisted': arm['frozen']['resultsOfThisSetExisted'], 'ledger': arm['ledger'], 'tornLines': arm['torn'], 'gapOffsetPx': arm['offsets'],
                        'rows': [{'kind': kind, 'by': by, 'of': of, **tally(found)} for kind, by, of, found in slices(arm['found'])]} for name, arm in arms.items()},
        'pairs': [{'first': a, 'second': b, 'kinds': compare(arms[a]['found'], arms[b]['found'])} for i, a in enumerate(names) for b in names[i + 1:]],
    }


def percent(value):
    return '' if value is None else f'{100 * value:.1f}%'


def markdown(summary):
    note = summary['set']
    out = ['# First answers of local recognisers', '', summary['scope'], '',
           f"{note['samples']} samples, split `{note['split']}`, batch `{note['batch']}`, truth version {note['truthVersion']}, set `{summary['set']['digest'][:16]}`. {note['labels']}", '',
           'Rate: right first answers over all frozen samples. Refusals, timeouts and failures of the component count as not right. 95% intervals: Wilson, over samples; three sources are too few for an interval over sources.']
    for name, arm in summary['arms'].items():
        out += ['', f"## {name} ({arm['role']})", '', f"Build `{arm['component_build']}`.", '', '| Kind | Slice | Right / n | Rate | 95% | Unknown | Rate if unknown were right | Wrong | Refused | Timeout | Failed | ms p50 | ms p90 |', '|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|']
        for row in arm['rows']:
            if row['by'] != 'cell':
                ms = ['' if row[key] is None else f'{row[key]:.0f}' for key in ('ms_p50', 'ms_p90')]
                out.append(f"| {row['kind']} | {(row['by'] + ' ' + row['of']).strip()} | {row['right']}/{row['n']} | {percent(row['rate'])} | {percent(row['low95'])} to {percent(row['high95'])} | {row['unknown']} | {percent(row['if_unknown_right'])} | {row['wrong']} | {row['refused']} | {row['timeout']} | {row['component_error']} | {ms[0]} | {ms[1]} |")
        if arm['gapOffsetPx']:
            o = arm['gapOffsetPx']
            out += ['', f"Gap answers minus the true left edge, in pixels: median {o['p50']:.0f}, middle 80% from {o['p10']:.0f} to {o['p90']:.0f} ({o['answers']} answers)."]
    if summary['pairs']:
        out += ['', '## The same samples under two components', '', '| First | Second | Kind | n | Both | Only first | Only second | Neither | Second minus first | Sign test p |', '|---|---|---|---:|---:|---:|---:|---:|---:|---:|']
        for pair in summary['pairs']:
            for row in pair['kinds']:
                difference = '' if row['difference'] is None else f"{100 * row['difference']:+.1f} points"
                out.append(f"| {pair['first']} | {pair['second']} | {row['kind']} | {row['n']} | {row['both']} | {row['only_first']} | {row['only_second']} | {row['neither']} | {difference} | {row['p_sign']:.2g} |")
    return '\n'.join(out) + '\n'


def write(folder, out):
    out = Path(out)
    summary = summarise(folder)
    out.mkdir(parents=True, exist_ok=True)
    (out / 'summary.json').write_text(json.dumps(summary, indent=1, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    (out / 'summary.md').write_text(markdown(summary), encoding='utf-8', newline='\n')
    with open(out / 'summary.csv', 'w', encoding='utf-8', newline='') as target:
        rows = [{'arm': name, 'role': arm['role'], **row} for name, arm in summary['arms'].items() for row in arm['rows']]
        table = csv.DictWriter(target, list(rows[0]) if rows else ['arm'])
        table.writeheader()
        table.writerows(rows)
    return summary
