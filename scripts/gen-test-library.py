#!/usr/bin/env python3
"""Generate a small tagged music library for developing Liner against Navidrome.

Writes quiet sine-tone WAV files with ID3v2.3 tags (title, artist, album, track,
disc, year, genre) and, but for one album, an embedded PNG cover, so Navidrome can index them.
Two files in Untagged/Intaglio have no tags at all.
Titles/durations match real songs so online lyric lookup can be exercised.

    python3 scripts/gen-test-library.py ./dev/music [synthetic_albums | --moved | --names | --editions]

The optional second argument adds that many synthetic albums (10 short
tracks each) for load testing. With --moved instead, one album has another
name and one is missing, for trying out a change of servers; --names writes
only the NAMES albums, and --editions one album twice, in two folders.
"""
import functools
import math
import os
import struct
import sys
import zlib

RATE = 8000  # 8 kHz mono 8-bit keeps files small

ALBUMS = [
    {
        "album": "STRAY SHEEP", "artist": "米津玄師", "year": 2020, "genre": "J-Pop",
        "color": (196, 72, 58),
        "tracks": [(1, 1, "Lemon", 256), (1, 2, "馬と鹿", 252), (1, 3, "感電", 274)],
    },
    {
        "album": "The Book", "artist": "YOASOBI", "year": 2021, "genre": "J-Pop",
        "color": (52, 90, 170),
        "tracks": [(1, 1, "夜に駆ける", 261), (1, 2, "群青", 249), (2, 1, "ハルジオン", 238)],
    },
    {
        "album": "范特西", "artist": "周杰倫", "year": 2001, "genre": "Mandopop",
        "color": (40, 120, 90),
        "tracks": [(1, 1, "简单爱", 270), (1, 2, "双截棍", 202)],
    },
    {
        # no cover, to fetch one online
        "album": "only my railgun", "artist": "fripSide", "year": 2009, "genre": "Anime",
        "color": None,
        "tracks": [(1, 1, "only my railgun", 257), (1, 2, "late in autumn", 284)],
    },
    {
        # a joint credit, one half of which has an album of its own
        "album": "Joint Single", "artist": "YOASOBI × Mili", "year": 2022, "genre": "J-Pop",
        "color": (120, 70, 150),
        "tracks": [(1, 1, "Duet", 30), (1, 2, "Duet (Instrumental)", 30)],
    },
    {
        # a credit Navidrome splits by itself
        "album": "Tagged Pair", "artist": "YOASOBI / Reol", "year": 2023, "genre": "J-Pop",
        "color": (60, 130, 150),
        "tracks": [(1, 1, "Pair", 30), (1, 2, "Pair (Instrumental)", 30)],
    },
]

# One artist under three names, the last only on a compilation, and a singer
# without an album. A library of its own (--names): other tests count artists.
NAMES = [
    {"album": "Alpha", "artist": "majiko", "year": 2019, "genre": "J-Pop", "color": (150, 60, 90), "tracks": [(1, 1, "One", 20)]},
    {"album": "Beta", "artist": "まじ娘", "year": 2015, "genre": "J-Pop", "color": (70, 60, 150), "tracks": [(1, 1, "Two", 20)]},
    {"album": "Compilation", "artist": "Various Artists", "year": 2020, "genre": "J-Pop", "color": (60, 130, 90),
     "tracks": [(1, 1, "Three", 20), (1, 2, "Four", 20)], "performers": ["majiko (まじ娘)", "Guest Singer"]},
]


def png(w, h, rgb):
    """A simple diagonal-gradient PNG."""
    r0, g0, b0 = rgb
    rows = []
    for y in range(h):
        row = bytearray([0])
        for x in range(w):
            t = (x + y) / (w + h)
            row += bytes((int(r0 * (1 - t) + 20 * t), int(g0 * (1 - t) + 20 * t), int(b0 * (1 - t) + 30 * t)))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def frame(fid, payload):
    return fid.encode() + struct.pack(">I", len(payload)) + b"\x00\x00" + payload


def text_frame(fid, s):
    return frame(fid, b"\x01" + s.encode("utf-16"))  # UTF-16 with BOM


def syncsafe(n):
    return bytes(((n >> 21) & 0x7F, (n >> 14) & 0x7F, (n >> 7) & 0x7F, n & 0x7F))


def id3(meta, cover):
    frames = b"".join([
        text_frame("TIT2", meta["title"]), text_frame("TPE1", meta.get("performer", meta["artist"])),
        text_frame("TPE2", meta["artist"]), text_frame("TALB", meta["album"]),
        text_frame("TRCK", str(meta["track"])), text_frame("TPOS", str(meta["disc"])),
        text_frame("TYER", str(meta["year"])), text_frame("TCON", meta["genre"]),
        frame("APIC", b"\x00image/png\x00\x03\x00" + cover) if cover else b"",
    ])
    return b"ID3\x03\x00\x00" + syncsafe(len(frames)) + frames


@functools.lru_cache(maxsize=None)
def tone(seconds, freq):
    return bytes(int(128 + 6 * math.sin(2 * math.pi * freq * i / RATE)) for i in range(RATE * seconds))


def wav(seconds, freq, tag):
    pcm = tone(seconds, freq)
    fmt = struct.pack("<HHIIHH", 1, 1, RATE, RATE, 1, 8)
    body = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(pcm)) + pcm
    if len(pcm) % 2:
        body += b"\x00"
    if tag:
        body += b"id3 " + struct.pack("<I", len(tag)) + tag + (b"\x00" if len(tag) % 2 else b"")
    return b"RIFF" + struct.pack("<I", len(body)) + body


def synthetic(n):
    for i in range(n):
        yield {
            "album": f"Synthetic Album {i:04d}", "artist": f"Bench Artist {i % 40:02d}",
            "year": 1970 + i % 55, "genre": ["Rock", "Jazz", "J-Pop", "Classical", "Electronic"][i % 5],
            "color": ((i * 53) % 255, (i * 97) % 255, (i * 31) % 255),
            "tracks": [(1 + t // 6, t % 6 + 1, f"Track {t + 1:02d}", 20 + (i + t) % 25) for t in range(10)],
        }


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "dev/music"
    moved = sys.argv[2:] == ["--moved"]
    names = sys.argv[2:] == ["--names"]
    editions = sys.argv[2:] == ["--editions"]
    extra = int(sys.argv[2]) if len(sys.argv) > 2 and not moved and not names and not editions else 0
    albums = [ALBUMS[0], dict(ALBUMS[0], folder="STRAY SHEEP Hi-res")] if editions else NAMES if names else ALBUMS + list(synthetic(extra))
    if moved:
        albums = [dict(a, album={"范特西": "Fantasy"}.get(a["album"], a["album"])) for a in albums if a["artist"] != "fripSide"]
    for a in albums:
        cover = a["color"] and png(240, 240, a["color"])
        d = os.path.join(out, a["artist"], a.get("folder", a["album"]))
        os.makedirs(d, exist_ok=True)
        for i, (disc, track, title, secs) in enumerate(a["tracks"]):
            meta = dict(a, title=title, track=track, disc=disc)
            if "performers" in a:
                meta["performer"] = a["performers"][i]
            path = os.path.join(d, f"{disc}-{track:02d} {title}.wav")
            if os.path.exists(path):
                continue
            with open(path, "wb") as f:
                f.write(wav(secs, 220 + 55 * i, id3(meta, cover)))
            if not a["album"].startswith("Synthetic"):
                print("wrote", path)
    if names or editions:
        return
    # files without any tags: Navidrome files them under "[Unknown Album]",
    # which Liner lists as tags to fill in
    d = os.path.join(out, "Untagged", "Intaglio")
    os.makedirs(d, exist_ok=True)
    for i, name in enumerate(["01. インタリオ", "02. 灰色"]):
        path = os.path.join(d, name + ".wav")
        if not os.path.exists(path):
            with open(path, "wb") as f:
                f.write(wav(20, 330 + 55 * i, b""))
            print("wrote", path)


if __name__ == "__main__":
    main()
