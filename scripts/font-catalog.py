#!/usr/bin/env python3
"""Write server/internal/webfonts/catalog.json: the lyric fonts an
administrator can download to the server, with the size and checksum of what
the server will fetch.

    scripts/font-catalog.py [node_modules]

Takes the packages from the npm registry, whose checksums npm verifies, or
from a node_modules folder. To update a font, change its version here and run
this again; servers keep the version they have.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import sys
import tarfile
import tempfile

OUT = pathlib.Path(__file__).resolve().parent.parent / "server/internal/webfonts/catalog.json"

# Family, version, sheets (a weight, or the name of one). Those the styles use
# by themselves come first.
FONTSOURCE = [
    ("Noto Sans SC", "5.3.2", [400, 500, 700, 900]),
    ("Noto Serif SC", "5.3.2", [400, 600, 900]),
    ("Noto Sans TC", "5.3.2", [400, 500, 700, 900]),
    ("Noto Serif TC", "5.3.2", [400, 600, 900]),
    ("Noto Sans JP", "5.3.2", [400, 500, 700, 900]),
    ("Noto Serif JP", "5.3.2", [400, 600, 900]),
    ("Shippori Mincho", "5.3.1", [400, 600, 800]),
    ("Noto Sans KR", "5.3.2", [400, 500, 700, 900]),
    ("Noto Serif KR", "5.3.2", [400, 600, 900]),
    ("Zen Kaku Gothic New", "5.3.2", [400, 500, 700, 900]),
    ("Zen Maru Gothic", "5.3.2", [500, 700, 900]),
    ("Kaisei Tokumin", "5.3.2", [400, 500, 700, 800]),
    ("Klee One", "5.3.2", [400, 600]),
    ("Yuji Syuku", "5.3.2", [400]),
    ("RocknRoll One", "5.3.2", [400]),
    ("Dela Gothic One", "5.3.1", [400]),
    ("DotGothic16", "5.3.2", [400]),
    ("Ma Shan Zheng", "5.3.2", [400]),
    ("Zhi Mang Xing", "5.3.1", [400]),
    ("ZCOOL XiaoWei", "5.3.1", [400]),
    ("ZCOOL KuaiLe", "5.3.1", [400]),
    ("ZCOOL QingKe HuangYou", "5.3.1", [400]),
    ("Long Cang", "5.3.1", [400]),
    ("Smiley Sans", "6.0.3", ["400-italic"]),
    ("LXGW Marker Gothic", "6.0.1", [400]),
    ("Fusion Pixel 12px Proportional SC", "6.0.2", [400]),
    ("Chiron GoRound TC", "5.3.2", [400, 500, 700]),
    ("Huninn", "5.3.2", [400]),
    ("LXGW WenKai TC", "5.3.2", [300, 400, 700]),
]
FONTS = [(f, "@fontsource/" + f.lower().replace(" ", "-"), v, [f"{w}.css" for w in ws], "LICENSE") for f, v, ws in FONTSOURCE]
FONTS.insert(9, ("LXGW WenKai", "lxgw-wenkai-webfont", "1.7.0", [f"lxgwwenkai-{w}.css" for w in ("light", "regular", "bold")], "OFL.txt"))
# Not on Fontsource: one sheet for all weights, in slices of 256 code points.
FONTS += [
    ("LXGW 975 Yuan SC", "@free-fonts/lxgw-975-yuan", "1.0.0", ["lxgw-975-yuan.css"], "LICENSE"),
    ("Zhuque Fangsong", "@free-fonts/zhuque-fangsong", "1.0.0", ["zhuque-fangsong.css"], "LICENSE"),
]


def package(name, version, modules, tmp):
    if modules:
        root = pathlib.Path(modules) / name
    else:
        out = subprocess.run(["npm", "pack", "--silent", f"{name}@{version}"], cwd=tmp, check=True, capture_output=True, text=True)
        root = pathlib.Path(tmp) / name.replace("/", "_")
        with tarfile.open(pathlib.Path(tmp) / out.stdout.split()[-1]) as t:
            t.extractall(root, filter="data")
        root /= "package"
    have = json.loads((root / "package.json").read_text())["version"]
    if have != version:
        sys.exit(f"{name}: {have} instead of {version}")
    return root


def main():
    modules = sys.argv[1] if len(sys.argv) > 1 else None
    catalog = []
    for family, name, version, sheets, licence in FONTS:
        with tempfile.TemporaryDirectory() as tmp:
            root = package(name, version, modules, tmp)
            files = {*sheets, licence}
            for s in sheets:
                # the same files as fontURL in webfonts.go
                files.update(re.findall(r"""url\(['"]?(?:\./)?((?:files|fonts)/[A-Za-z0-9-]+\.woff2)['"]?\)""", (root / s).read_text()))
            # the same sum as digest() in webfonts.go
            total, digest = 0, hashlib.sha256()
            for f in sorted(files):
                data = (root / f).read_bytes()
                total += len(data)
                digest.update(f"{hashlib.sha256(data).hexdigest()}  {f}\n".encode())
        catalog.append({
            "id": name.split("/")[-1].removesuffix("-webfont"), "family": family, "package": name, "version": version,
            "sheets": sheets, "license": licence, "size": total, "sha256": digest.hexdigest(),
        })
        print(f"{family}: {len(files)} files, {total / 1e6:.1f} MB")
    OUT.write_text("[\n" + ",\n".join("  " + json.dumps(c) for c in catalog) + "\n]\n")
    print(f"{sum(c['size'] for c in catalog) / 1e6:.0f} MB in all")


main()
