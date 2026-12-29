# E5b · Is the first answer right?

[Simplified Chinese](README.zh-CN.md) · [Paper experiments](../README.md)

A recogniser that is right at the third try has already failed twice. E5b asks each component **once** about each picture and counts what came back first: a text in a picture, the position of one gap, several named objects in order.

Everything is offline and drawn here. The pictures look like nobody's product. No page, site, login or submit step is involved, and no answer goes anywhere but into a file. **The numbers measure local recognition of these pictures. They do not estimate how often any site would be passed.**

## What is asked

| Kind | Three drawing methods | Right when |
|---|---|---|
| `text` | `type`: font outlines · `stroke`: distance to strokes on a warped plane · `matrix`: a board of lamps | the whole string matches; case is ignored |
| `gap` | `shapes`: painted polygons · `relief`: computed terrain · `mosaic`: cells with joints | the left edge is at most 5 px off |
| `ordered` | `characters`: a font, asked by name · `icons`: outlines, asked by a picture strip · `tiles`: strokes on tiles, asked by name | every object in order, each within 24 px |

3 kinds × 3 sources × 5 levels × 20 samples = **900**. [`design.json`](design.json) holds the amounts of each level, the tolerances, the characters that never appear together, and the templates, fonts and shapes of the development and the test part, which share none. Letters are the exception: both parts use the same alphabet in different fonts and strokes.

## Run

Python 3.11 or newer. Drawing the set needs the Windows fonts named in `draw/base.py`; `set.json` records their hashes. Use `--fonts FOLDER` elsewhere.

```sh
python -m pip install -r paper/recognition/requirements.txt
python paper/recognition/cli.py make --split test --batch test-1 --out out/e5b
python paper/recognition/cli.py freeze --set out/e5b --waymark ../waymark-browser
python paper/recognition/cli.py run --set out/e5b --waymark ../waymark-browser
python paper/recognition/cli.py report --set out/e5b --out out/e5b-report
python -m unittest discover -s paper/recognition
```

`--python PATH` names the Python that has `ddddocr`; `--arm NAME` takes one component. The Waymark checkout is only read.

1. `make` draws the pictures from seeds, replaces repeats at the same level, and writes `manifest.jsonl`, `assets.zip` and, apart from them, `truth.jsonl`. `set.json` has their hashes.
2. `freeze` starts each component once and fixes its files, versions and models. It notes whether results of the set existed already.
3. `run` writes `source, family, asset_hash, seed, truth_version, component_build, attempt=1` to the disk **before** each question. The first reply, a refusal, a failure or 10 seconds without a reply closes the sample. There is no second question. After a crash, `--resume` goes on with what was never asked; the sample that was being asked stays unknown.
4. `report` is the only step that opens the truth. Refusals, timeouts and failures stay in the denominator as not right. Unknown samples U give the bounds S/N and (S+U)/N, and exit code 2. Tables: kind, source, level, each source left out, every cell, and pairs of components on the same samples.

Change a level or a truth after a result and it is another experiment: raise `truthVersion`, take a new batch name, keep the old result.

## Components

[`arms.json`](arms.json) lists them; `--arms FILE` takes another list. An arm may name the version it `expects`; another one is not frozen under its name. A component is any command that reads and writes lines of JSON:

```text
→ {"id": "hello", "op": "hello"}                          ← {"id": "hello", "build": {...}}
→ {"id": "…", "kind": "text", "images": {"image": PNG}}   ← {"id": "…", "answer": "A7KM"}
→ {… "kind": "gap", "images": {"background", "piece"}, "start": {"x", "y"}}   ← {… "answer": 171}
→ {… "kind": "ordered", "images": {"canvas"[, "prompt"]}[, "names": […]]}     ← {… "answer": [[x, y], …]}
```

Pictures are base64. `{"refused": "why"}` and `{"error": "why"}` are answers too. Source, level, seed and truth are never sent.

- **`waymark-0.41.0`** is the worker of a Waymark checkout (`python/ocr_worker.py`, ddddocr 1.6.1), called as `localSolvers.ts` calls it. Browser captures are replaced by the same picture with the piece at rest on it; dragging and clicking are left out. `reveal`, which compares pictures before and after a press, has nothing to compare in a still picture.
- **`waymark-0.41.0-gapfix`** is a what-if and no Waymark release: the same worker, with two corrections for the gap found by reading the code. Waymark 0.41.0 searches a capture that still shows the piece, and takes the middle of the match for its left edge.
- **`reference`** has no trained model: thresholds, outlines, template matching. It says how hard the pictures are for simple means.

## Public data, in tables of their own

`uci` makes a set from `optdigits.tes` of the [UCI handwritten digits](https://archive.ics.uci.edu/dataset/80/optical+recognition+of+handwritten+digits) (CC BY 4.0): single characters, so no rate for whole strings. `clevr` derives an ordered task from [CLEVR](https://cs.stanford.edu/people/jcjohns/clevr/) scene graphs (CC BY 4.0, 18 GB): three objects that one description names and that stand free. It is tested on synthetic scenes only and has not been run on CLEVR. MVTec AD is non-commercial and is not used. None of these is pooled with the 900.

## Limits

- The generator knows the truth. No person has labelled the pictures. `sheet` writes contact sheets without answers and an empty table, so that two people can check them independently.
- Three sources by one author are not a sample of anything. Read each source; the intervals (Wilson, 95%) are over samples and say nothing about a fourth source.
- Times are of one component at a time on one computer, through a pipe, without the browser.
- [E5a](https://github.com/guangxiangdebizi/waymark-browser/tree/main/benchmarks/challenge), telling a one-time code from a challenge, is measured in Waymark's own repository.
