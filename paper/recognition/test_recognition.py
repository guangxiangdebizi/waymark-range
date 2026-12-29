"""python -m unittest discover -s paper/recognition. Needs no ddddocr, no Waymark and no font files."""
import contextlib
import csv
import io
import json
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from PIL import Image  # noqa: E402

import cli  # noqa: E402
import dataset  # noqa: E402
import external  # noqa: E402
import report  # noqa: E402
import runner  # noqa: E402
from draw import ordered  # noqa: E402
from draw.base import Fonts  # noqa: E402
from draw.glyphs import MATRICES, SKELETONS  # noqa: E402
from judge import right  # noqa: E402
from ledger import Ledger, Sealed  # noqa: E402

DESIGN = dataset.load_design()
TOLERANCE = DESIGN['tolerance']

# A component that does as the environment of the test says; it keeps every request it was sent.
FAKE = r'''
import json, os, sys, time
mode, log = sys.argv[1], sys.argv[2]
for line in sys.stdin:
    asked = json.loads(line)
    if asked.get('op') == 'hello':
        print(json.dumps({'id': 'hello', 'build': {'fake': mode}}), flush=True)
        continue
    with open(log, 'a+', encoding='utf-8') as out:
        out.write(line)
        out.seek(0)
        count = len(out.readlines())
    reply = {'answer': 'NEVER'}
    if mode == 'mixed':
        reply = [{'answer': 'NEVER'}, {'refused': 'no'}, {'error': 'broke'}, {}][count % 4]
    if mode == 'slow' and count == 2:
        time.sleep(30)
    if mode == 'dies' and count == 2:
        sys.exit(3)
    print(json.dumps({'id': asked['id'], **reply}), flush=True)
    print(json.dumps({'id': asked['id'], 'answer': 'a second answer'}), flush=True)
'''


def small(cells=1):
    design = json.loads(json.dumps(DESIGN))
    design['samplesPerCell'] = {'test': cells, 'dev': cells}
    return design


class Folder(unittest.TestCase):
    def setUp(self):
        held = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(held.cleanup)
        self.at = Path(held.name)

    def set_of(self, name='set', split='test', design=None, batch='unit'):
        dataset.make(self.at / name, split, batch, Fonts(builtin=True), design or small())
        return self.at / name

    def fake(self, mode):
        script = self.at / 'fake.py'
        script.write_text(FAKE, encoding='utf-8')
        command = [sys.executable, str(script), mode, str(self.at / f'{mode}.log')]
        return {'role': 'unit', 'template': ['fake', mode], 'command': command, 'files': [script]}


class Sets(Folder):
    @classmethod
    def setUpClass(cls):
        cls.rows = {split: [(row, truth) for row, truth, _ in dataset.samples(DESIGN, split, 'unit', Fonts(builtin=True))] for split in ('test', 'dev')}

    def test_the_full_design_has_900_test_samples_in_equal_cells(self):
        cells = Counter((row['kind'], row['source'], row['level']) for row, _ in self.rows['test'])
        self.assertEqual(len(cells), 3 * 3 * 5)
        self.assertEqual(set(cells.values()), {20})
        self.assertEqual(Counter(row['kind'] for row, _ in self.rows['test']), {'text': 300, 'gap': 300, 'ordered': 300})
        self.assertEqual(len({row['asset_hash'] for row, _ in self.rows['test']}), 900)

    def test_development_and_test_share_no_seed_template_asset_or_picture(self):
        for field in ('seed', 'asset_hash', 'id'):
            self.assertFalse({row[field] for row, _ in self.rows['test']} & {row[field] for row, _ in self.rows['dev']}, field)
        for kind, sources in DESIGN['sources'].items():
            for source, spec in sources.items():
                for field in ('templates', 'assets'):
                    self.assertFalse(set(spec['test'][field]) & set(spec['dev'][field]), f'{kind}/{source}')
        for split, rows in self.rows.items():
            for row, _ in rows:
                spec = DESIGN['sources'][row['kind']][row['source']][split]
                self.assertIn(row['template'], spec['templates'])
                self.assertIn(row['asset'], spec['assets'])
        self.assertFalse(set(ordered.CHARACTERS['test']) & set(ordered.CHARACTERS['dev']))

    def test_truth_is_well_formed_and_unambiguous(self):
        for row, truth in self.rows['test'] + self.rows['dev']:
            if row['kind'] == 'text':
                self.assertTrue(set(truth['text']) <= set(DESIGN['alphabet']))
                self.assertTrue(right('text', truth, truth['text'].lower(), TOLERANCE))
            elif row['kind'] == 'gap':
                self.assertGreaterEqual(truth['x'], row['start']['x'] + 46 + 2 * TOLERANCE['gapPx'])
                self.assertEqual(truth['y'], row['start']['y'])
            else:
                points = truth['points']
                self.assertEqual(len(points), DESIGN['sources']['ordered'][row['source']]['levels'][row['level'] - 1]['targets'])
                self.assertTrue(all((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 > (2 * TOLERANCE['pointPx']) ** 2 for i, a in enumerate(points) for b in points[:i]))
                for group in DESIGN['neverTogether'].get(row['source'], []):
                    self.assertLess(len(set(group) & set(truth['names'])), 2)

    def test_the_same_seed_gives_the_same_bytes_and_another_batch_other_pictures(self):
        one, two, other = (self.set_of(name, batch=batch) for name, batch in (('a', 'x'), ('b', 'x'), ('c', 'y')))
        for name in ('manifest.jsonl', 'truth.jsonl', 'assets.zip'):
            self.assertEqual((one / name).read_bytes(), (two / name).read_bytes(), name)
        self.assertFalse({row['asset_hash'] for row in dataset.lines(one / 'manifest.jsonl')} & {row['asset_hash'] for row in dataset.lines(other / 'manifest.jsonl')})

    def test_a_changed_picture_or_manifest_is_noticed_and_a_folder_is_written_once(self):
        folder = self.set_of()
        with self.assertRaises(FileExistsError):
            self.set_of()
        with open(folder / 'manifest.jsonl', 'a', encoding='utf-8') as out:
            out.write('\n')
        with self.assertRaisesRegex(ValueError, 'manifest'):
            dataset.Set(folder)

    def test_every_letter_has_a_shape_in_every_drawing_method(self):
        for letters in (*SKELETONS.values(), *MATRICES.values()):
            self.assertEqual(set(letters), set(DESIGN['alphabet']))
        for split in ('test', 'dev'):
            self.assertTrue(set(DESIGN['sources']['ordered']['icons'][split]['assets']) <= set(ordered.ICONS))


class Ledgers(Folder):
    row = {'id': 'a', 'kind': 'text', 'source': 's', 'asset_hash': 'h', 'seed': 'e'}

    def test_registered_before_the_question_with_all_its_fields(self):
        ledger = Ledger(self.at / 'l.jsonl', 'build')
        ledger.register(self.row, 1)
        entry = json.loads((self.at / 'l.jsonl').read_text(encoding='utf-8'))
        self.assertEqual({k: entry[k] for k in ('source', 'family', 'asset_hash', 'seed', 'truth_version', 'component_build', 'attempt')},
                         {'source': 's', 'family': 'text', 'asset_hash': 'h', 'seed': 'e', 'truth_version': 1, 'component_build': 'build', 'attempt': 1})
        ledger.close()

    def test_a_second_question_and_a_second_answer_are_refused(self):
        ledger = Ledger(self.at / 'l.jsonl', 'build')
        with self.assertRaises(Sealed):
            ledger.seal(self.row, 'answered', 'X')
        ledger.register(self.row, 1)
        ledger.seal(self.row, 'answered', 'X')
        with self.assertRaises(Sealed):
            ledger.seal(self.row, 'answered', 'Y')
        with self.assertRaises(Sealed):
            ledger.register(self.row, 1)
        ledger.close()
        again = Ledger(self.at / 'l.jsonl', 'build', resume=True)
        with self.assertRaises(Sealed):
            again.register(self.row, 1)
        again.close()
        with self.assertRaises(FileExistsError):
            Ledger(self.at / 'l.jsonl', 'build')
        with self.assertRaisesRegex(ValueError, 'another build'):
            Ledger(self.at / 'l.jsonl', 'other', resume=True)


class Runs(Folder):
    def ran(self, mode, folder, **options):
        arm = self.fake(mode)
        runner.freeze(folder, mode, arm)
        runner.run(folder, mode, arm, log=lambda line: None, **options)
        return dataset.lines(folder / 'arms' / f'{mode}.jsonl')

    def test_a_component_sees_no_truth_source_level_or_seed(self):
        folder = self.set_of()
        truth = dataset.lines(folder / 'truth.jsonl')
        (folder / 'truth.jsonl').rename(self.at / 'kept-away.jsonl')
        self.ran('plain', folder)  # Runs without the file of answers.
        asked = dataset.lines(self.at / 'plain.log')
        self.assertEqual(len(asked), 45)
        allowed = {'text': {'id', 'kind', 'images'}, 'gap': {'id', 'kind', 'images', 'start'}, 'ordered': {'id', 'kind', 'images', 'names'}}
        for request in asked:
            self.assertLessEqual(set(request), allowed[request['kind']])
        words = json.dumps([{k: v for k, v in request.items() if k != 'images'} for request in asked], ensure_ascii=False)
        for row in truth:
            if 'text' in row['truth']:
                self.assertNotIn(f'"{row["truth"]["text"]}"', words)
        for hidden in ('source', 'level', 'seed', 'template', 'truth', 'points', 'shown'):
            self.assertNotIn(f'"{hidden}"', words)
        gaps = {row['id']: row['truth']['x'] for row in truth if 'x' in row['truth']}
        self.assertTrue(all(request['start']['x'] != gaps[request['id']] for request in asked if request['kind'] == 'gap'))
        for request in asked:
            for data in request['images'].values():
                self.assertEqual(Image.open(io.BytesIO(__import__('base64').b64decode(data))).info, {})

    def test_only_the_first_line_counts_and_everything_stays_in_the_denominator(self):
        folder = self.set_of()
        entries = self.ran('mixed', folder)
        self.assertNotIn('a second answer', json.dumps(entries))
        self.assertEqual([entry['event'] for entry in entries], ['registered', 'sealed'] * 45)
        summary = report.write(folder, self.at / 'out')
        rows = {row['kind']: row for row in summary['arms']['mixed']['rows'] if row['by'] == 'all'}
        self.assertEqual([rows[kind]['n'] for kind in ('text', 'gap', 'ordered')], [15, 15, 15])
        for what, total in (('right', 0), ('unknown', 0), ('timeout', 0)):
            self.assertEqual(sum(row[what] for row in rows.values()), total)
        self.assertGreater(sum(row['refused'] for row in rows.values()), 0)
        self.assertGreater(sum(row['component_error'] for row in rows.values()), 0)
        self.assertTrue(all(row['wrong'] + row['refused'] + row['component_error'] == 15 for row in rows.values()))
        self.assertTrue((self.at / 'out/summary.md').read_text(encoding='utf-8').isascii())
        with open(self.at / 'out/summary.csv', encoding='utf-8', newline='') as table:
            self.assertEqual(sum(row['by'] == 'cell' for row in csv.DictReader(table)), 45)

    def test_a_timeout_and_a_death_close_the_sample_and_the_rest_goes_on(self):
        design = small()
        design['timeoutMs'] = 3000
        folder = self.set_of(design=design)
        for mode, outcome in (('slow', 'timeout'), ('dies', 'component_error')):
            sealed = [entry for entry in self.ran(mode, folder) if entry['event'] == 'sealed']
            self.assertEqual(len(sealed), 45)
            self.assertEqual(sealed[1]['outcome'], outcome)
            self.assertEqual(sealed[2]['outcome'], 'answered')
            ids = [request['id'] for request in dataset.lines(self.at / f'{mode}.log')]
            self.assertEqual(len(ids), len(set(ids)))

    def test_a_crash_between_question_and_answer_is_unknown_for_good(self):
        folder, arm = self.set_of(), self.fake('plain')
        runner.freeze(folder, 'plain', arm)
        runner.run(folder, 'plain', arm, log=lambda line: None, stop_after=10)
        path = folder / 'arms/plain.jsonl'
        kept = path.read_text(encoding='utf-8').split('\n')
        path.write_text('\n'.join(kept[:19]) + '\n' + kept[19][:25], encoding='utf-8', newline='\n')  # The tenth answer was cut off while it was written.
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(cli.main(['report', '--set', str(folder), '--out', str(self.at / 'half')]), 2)
        half = json.loads((self.at / 'half/summary.json').read_text(encoding='utf-8'))
        self.assertEqual(sum(row['unknown'] for row in half['arms']['plain']['rows'] if row['by'] == 'all'), 36)
        runner.run(folder, 'plain', arm, resume=True, log=lambda line: None)
        rows = [row for row in report.summarise(folder)['arms']['plain']['rows'] if row['by'] == 'all']
        self.assertEqual(sum(row['unknown'] for row in rows), 1)
        self.assertEqual(sum(row['n'] for row in rows), 45)
        hurt = next(row for row in rows if row['unknown'])
        self.assertEqual((hurt['if_unknown_wrong'], hurt['if_unknown_right']), (0, 1 / 15))
        ids = [request['id'] for request in dataset.lines(self.at / 'plain.log')]
        self.assertEqual(len(ids), len(set(ids)))

    def test_a_changed_component_or_ledger_does_not_pass(self):
        folder, arm = self.set_of(), self.fake('plain')
        runner.freeze(folder, 'plain', arm)
        with self.assertRaises(FileExistsError):
            runner.freeze(folder, 'plain', arm)
        with self.assertRaisesRegex(ValueError, 'this arm is fake other'):
            runner.freeze(folder, 'named-wrong', {**arm, 'expects': {'fake': 'other'}})
        with open(arm['files'][0], 'a', encoding='utf-8') as script:
            script.write('\n# changed\n')
        with self.assertRaisesRegex(ValueError, 'component is not the frozen one'):
            runner.run(folder, 'plain', arm)
        row = dataset.lines(folder / 'manifest.jsonl')[0]
        first = {'event': 'registered', 'id': row['id'], 'asset_hash': row['asset_hash'], 'component_build': 'b', 'attempt': 1}
        for ledger in ([first, first], [{**first, 'event': 'sealed'}], [{**first, 'attempt': 2}]):
            with self.assertRaises(ValueError):
                report.outcomes([row], {}, ledger, TOLERANCE)

    def test_the_reference_component_answers_through_the_same_door(self):
        folder = self.set_of(split='dev')
        arms = runner.load_arms(HERE / 'arms.json', {'here': HERE, 'python': sys.executable, 'waymark': '', 'fonts': self.at})
        runner.freeze(folder, 'reference', arms['reference'])
        runner.run(folder, 'reference', arms['reference'], log=lambda line: None)
        rows = {(row['kind'], row['by'], row['of']): row for row in report.summarise(folder)['arms']['reference']['rows']}
        self.assertEqual(sum(rows[kind, 'all', '']['component_error'] for kind in ('text', 'gap', 'ordered')), 0)
        self.assertGreaterEqual(rows['gap', 'source', 'shapes']['right'], 3)


class Judging(unittest.TestCase):
    def test_all_or_nothing(self):
        self.assertTrue(right('text', {'text': 'A7K'}, 'a7k', TOLERANCE))
        for wrong in ('A7', 'A7K9', '', None, 7):
            self.assertFalse(right('text', {'text': 'A7K'}, wrong, TOLERANCE))
        for answer, verdict in ((105, True), (95.0, True), (105.1, False), ('100', False), (float('nan'), False), (True, False), (None, False)):
            self.assertIs(right('gap', {'x': 100}, answer, TOLERANCE), verdict)
        truth = {'points': [[50, 50], [150, 50]]}
        self.assertTrue(right('ordered', truth, [[60, 60], [150, 74]], TOLERANCE))
        for wrong in ([[150, 50], [50, 50]], [[50, 50]], [[50, 50], [150, 50], [1, 1]], [[50, 50], [150, 75]], [[50, 50], None], 'x', [50, 50]):
            self.assertFalse(right('ordered', truth, wrong, TOLERANCE))

    def test_intervals_and_the_sign_test(self):
        low, high = report.wilson(0, 300)
        self.assertEqual(low, 0)
        self.assertAlmostEqual(high, 0.01264, 4)
        self.assertEqual(report.wilson(0, 0), (None, None))
        self.assertAlmostEqual(report.sign_test(0, 6), 2 / 64)
        self.assertEqual(report.sign_test(3, 3), 1.0)

    def test_leaving_a_source_out_keeps_the_other_two(self):
        found = [{'kind': 'gap', 'source': source, 'level': 1, 'said': said, 'ms': 1.0} for source, said in (('a', 'right'), ('b', 'wrong'), ('c', 'right'), ('c', 'unknown'))]
        rows = {(by, of): report.tally(part) for _, by, of, part in report.slices(found)}
        self.assertEqual((rows['without source', 'a']['right'], rows['without source', 'a']['n']), (1, 3))
        self.assertEqual((rows['all', '']['if_unknown_wrong'], rows['all', '']['if_unknown_right']), (0.5, 0.75))


class External(Folder):
    def test_digits_keep_official_labels_and_drop_repeats(self):
        ink = [0] * 64
        ink[27] = 16
        data = self.at / 'optdigits.tes'
        data.write_text('\n'.join(','.join(map(str, [*values, label])) for values, label in ((ink, 7), (ink, 7), ([3] * 64, 0))) + '\n', encoding='ascii')
        note = external.make_digits(data, self.at / 'digits')
        self.assertEqual((note['samples'], note['flow'], note['split']), (2, {'rows': 3, 'duplicates': 1}, 'external'))
        self.assertEqual([row['truth']['text'] for row in dataset.lines(self.at / 'digits/truth.jsonl')], ['7', '0'])

    def test_scene_graphs_give_named_objects_in_order(self):
        def thing(size, color, x, y):
            return {'size': size, 'color': color, 'material': 'metal', 'shape': 'cube', 'pixel_coords': [x, y, 9.5]}
        free = [thing('large', 'red', 60, 60), thing('small', 'blue', 200, 80), thing('large', 'green', 320, 200)]
        scenes = [{'image_filename': 'one.png', 'objects': [*free, thing('small', 'gray', 100, 250), thing('small', 'gray', 400, 60)]},
                  {'image_filename': 'two.png', 'objects': [*free[:2], thing('large', 'green', 210, 90)]}]
        for n, scene in enumerate(scenes):
            Image.new('RGB', (480, 320), (n, 0, 0)).save(self.at / scene['image_filename'])
        (self.at / 'scenes.json').write_text(json.dumps({'info': {'split': 'val'}, 'scenes': scenes}), encoding='utf-8')
        note = external.make_scenes(self.at / 'scenes.json', self.at, self.at / 'clevr', 'val')
        self.assertEqual((note['samples'], note['flow']['without three free objects']), (1, 1))
        truth = dataset.lines(self.at / 'clevr/truth.jsonl')[0]['truth']
        where = {external.describe(item): item['pixel_coords'][:2] for item in free}
        self.assertEqual(sorted(truth['names']), sorted(where))
        self.assertEqual(truth['points'], [where[name] for name in truth['names']])


if __name__ == '__main__':
    unittest.main()
