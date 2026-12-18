#!/usr/bin/env python3
"""Regenerate the bundled LD-80 bitmap data. Only needed to update the fonts.

Pass these three upstream downloads as arguments, in order:
https://github.com/TakWolf/ark-pixel-font/releases/download/2026.11.10/ark-pixel-font-12px-monospaced-bdf-v2026.11.10.zip
https://github.com/TakWolf/fusion-pixel-font/releases/download/2026.11.10/fusion-pixel-font-12px-monospaced-bdf-v2026.11.10.zip
https://unifoundry.com/pub/unifont/unifont-18.0.02/font-builds/unifont-18.0.02.hex.gz
All are used under SIL OFL 1.1. See web/public/fonts/ld80/.
"""

import gzip
from pathlib import Path
import re
import struct
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
licenses = root / 'web/public/fonts/ld80'


def read_unifont(path):
    glyphs = {}
    with gzip.open(path, 'rt') as source:
        for line in source:
            code, bitmap = line.strip().split(':')
            width = len(bitmap) // 4
            rows = [int(row, 16) << (16 - width) for row in re.findall('.' * (width // 4), bitmap)]
            glyphs[int(code, 16)] = width, rows
    return glyphs


def read_pixel_font(path, name, notices):
    with zipfile.ZipFile(path) as archive:
        bdf = archive.read(f'{name}-12px-monospaced-zh_hans.bdf').decode()
        for source, dest in notices.items():
            (licenses / dest).write_bytes(archive.read(source))
    # Place BDF ink inside the original 12-dot em square (10 ascent, 2 descent).
    # Skip control glyphs and the special 30-dot diagnostic symbols.
    glyphs = {}
    for entry in bdf.split('STARTCHAR ')[1:]:
        code = int(re.search(r'ENCODING (\d+)', entry)[1])
        width = int(re.search(r'DWIDTH (\d+)', entry)[1])
        if width not in (6, 12) or code == 0xfffe:
            continue
        _, height, x, y = map(int, re.search(r'BBX (.+)', entry)[1].split())
        if height > 12:  # vertical kana repeat marks span two cells
            continue
        rows = [0] * 12
        for i, row in enumerate(entry.split('BITMAP\n')[1].splitlines()[:height]):
            rows[10 - y - height + i] = int(row.ljust(4, '0'), 16) >> x
        glyphs[code] = width, rows
    return glyphs


def write(name, glyphs):
    # One record per character: 24-bit code point, 8-bit advance, then 12 or 16
    # big-endian row masks. Bit 15 is always the leftmost pixel.
    data = bytearray()
    for code, (width, rows) in sorted(glyphs.items()):
        data.extend(struct.pack(f'>I{len(rows)}H', code << 8 | width, *rows))
    dest = root / f'web/src/lumina/styles/ld80-{name}.bin'
    dest.write_bytes(gzip.compress(data, mtime=0))
    print(f'{name}: {len(glyphs)} glyphs, {dest.stat().st_size} bytes')


ark, fusion, unifont = sys.argv[1:]
write('ark', read_pixel_font(ark, 'ark-pixel', {'OFL.txt': 'Ark-Pixel-OFL.txt'}))
write('fusion', read_pixel_font(fusion, 'fusion-pixel', {
    'OFL.txt': 'Fusion-Pixel-OFL.txt',
    'LICENSES/cubic-11/OFL.txt': 'Cubic-11-OFL.txt',
    'LICENSES/galmuri/LICENSE.txt': 'Galmuri-OFL.txt',
}))
write('unifont', read_unifont(unifont))
