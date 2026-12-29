"""Contact sheets of a set without its answers, for two people to read independently, with an empty table to fill in."""
import csv
import io
from pathlib import Path

from PIL import Image, ImageDraw

from dataset import Set


def _card(row, images):
    pictures = [Image.open(io.BytesIO(images[name])).convert('RGBA') for name in sorted(images, key=lambda name: name in ('piece', 'prompt'))]
    said = ' '.join(row.get('names') or [])
    card = Image.new('RGB', (max(p.width for p in pictures) + 8, sum(p.height + 4 for p in pictures) + 16), 'white')
    ImageDraw.Draw(card).text((4, 1), f"{row['id'][:8]}  {said if said.isascii() else ''}", fill='black')
    y = 14
    for p in pictures:
        card.paste(p, (4, y), p)
        y += p.height + 4
    return card


def write(folder, out, across=5):
    held, out = Set(folder), Path(out)
    out.mkdir(parents=True)
    made = []
    for kind, source in dict.fromkeys((row['kind'], row['source']) for row in held.rows):
        cards = [_card(row, held.images(row)) for row in held.rows if (row['kind'], row['source']) == (kind, source)]
        width, height = max(c.width for c in cards), max(c.height for c in cards)
        page = Image.new('RGB', (across * (width + 6), -(-len(cards) // across) * (height + 6)), '#999')
        for i, card in enumerate(cards):
            page.paste(card, (i % across * (width + 6), i // across * (height + 6)))
        made.append(out / f'{kind}-{source}.png')
        page.save(made[-1])
    with open(out / 'read-by.csv', 'w', encoding='utf-8-sig', newline='') as target:
        table = csv.writer(target)
        table.writerow(['id', 'kind', 'source', 'asked for', 'reader 1', 'reader 2', 'more than one right answer?'])
        table.writerows([row['id'][:8], row['kind'], row['source'], ' '.join(row.get('names') or []), '', '', ''] for row in held.rows)
    return [*made, out / 'read-by.csv']
