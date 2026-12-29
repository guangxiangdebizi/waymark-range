"""python paper/recognition/cli.py make | freeze | run | report | sheet | uci | clevr. See README.md."""
import argparse
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import dataset  # noqa: E402
import external  # noqa: E402
import report  # noqa: E402
import runner  # noqa: E402
from draw.base import Fonts  # noqa: E402


def main(argv=None):
    parser = argparse.ArgumentParser(prog='cli.py', description='First answers of local recognisers on pictures made for this measurement.')
    commands = parser.add_subparsers(dest='command', required=True)
    fonts = argparse.ArgumentParser(add_help=False)
    fonts.add_argument('--fonts', help="folder with the font files of design.json; 'builtin' draws with one free face to check the program only")
    make = commands.add_parser('make', parents=[fonts], help='draw a set and its truth')
    make.add_argument('--split', choices=('dev', 'test'), required=True)
    make.add_argument('--batch', required=True, help='a name; another name gives other seeds')
    uci = commands.add_parser('uci', help='UCI handwritten digits as a set of its own')
    uci.add_argument('--data', type=Path, required=True, help='optdigits.tes of the official archive')
    clevr = commands.add_parser('clevr', help='CLEVR scenes as a set of its own')
    clevr.add_argument('--scenes', type=Path, required=True)
    clevr.add_argument('--images', type=Path, required=True)
    clevr.add_argument('--batch', default='val')
    for sub in (make, uci, clevr):
        sub.add_argument('--out', type=Path, required=True, help='a new folder')
    components = argparse.ArgumentParser(add_help=False, parents=[fonts])
    components.add_argument('--arm', action='append', help='only this one; may be repeated')
    components.add_argument('--arms', type=Path, default=HERE / 'arms.json')
    components.add_argument('--waymark', type=Path, default=os.environ.get('WAYMARK_SOURCE'), help='a Waymark checkout')
    components.add_argument('--python', default=sys.executable, help='the Python that has ddddocr')
    freeze = commands.add_parser('freeze', parents=[components], help='fix the components before the first question')
    run = commands.add_parser('run', parents=[components], help='ask every sample once')
    run.add_argument('--resume', action='store_true', help='go on after a stop; a sample that was being asked stays unknown')
    tell = commands.add_parser('report', help='count, by kind, source and level')
    tell.add_argument('--out', type=Path, required=True)
    sheet = commands.add_parser('sheet', help='contact sheets for two people to check, without the answers')
    sheet.add_argument('--out', type=Path, required=True)
    for sub in (freeze, run, tell, sheet):
        sub.add_argument('--set', type=Path, required=True)
    options = parser.parse_args(argv)

    if options.command == 'make':
        note = dataset.make(options.out, options.split, options.batch, Fonts(None if options.fonts == 'builtin' else options.fonts, options.fonts == 'builtin'))
    elif options.command == 'uci':
        note = external.make_digits(options.data, options.out)
    elif options.command == 'clevr':
        note = external.make_scenes(options.scenes, options.images, options.out, options.batch)
    elif options.command in ('freeze', 'run'):
        places = {'here': HERE, 'python': options.python, 'waymark': options.waymark or '', 'fonts': options.fonts or Fonts().folder}
        arms = runner.load_arms(options.arms, places)
        for name in options.arm or arms:
            if '{waymark}' in ' '.join(arms[name]['template']) and not options.waymark:
                parser.error(f'{name} needs --waymark')
            if options.command == 'freeze':
                frozen = runner.freeze(options.set, name, arms[name])
                print(f"{name}: build {frozen['component_build']}")
            else:
                runner.run(options.set, name, arms[name], options.resume)
                print(f'{name}: done')
        return 0
    elif options.command == 'sheet':
        import sheet as sheets
        print('\n'.join(map(str, sheets.write(options.set, options.out))))
        return 0
    else:
        summary = report.write(options.set, options.out)
        unknown = sum(row['unknown'] for arm in summary['arms'].values() for row in arm['rows'] if row['by'] == 'all')
        print(options.out / 'summary.md')
        return 2 if unknown or not summary['arms'] else 0
    print(f"{note['samples']} samples {note['perKind']}, manifest {note['sha256']['manifest.jsonl'][:16]}, truth {note['sha256']['truth.jsonl'][:16]}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
