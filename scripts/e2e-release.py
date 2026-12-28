#!/usr/bin/env python3
"""Puts a made-up MusicBrainz release into the cache of a throwaway Liner
(web/e2e/incoming.mjs): the search for "TEST-0001" finds it."""
import datetime
import hashlib
import json
import sqlite3
import sys

ID = "11111111-2222-4333-8444-555555555555"
release = {
    "id": ID, "title": "夜の海", "artist": "测试歌手", "date": "2011-05-04", "firstYear": 2001, "country": "JP",
    "labels": ["Test"], "catalogNo": ["TEST-0001"], "lang": "ja",
    "media": [
        {"no": 1, "format": "CD", "tracks": [{"no": 1, "title": "海辺", "length": 1}, {"no": 2, "title": "灯台", "length": 200}, {"no": 3, "title": "帰り道"}]},
        {"no": 2, "format": "CD", "title": "Bonus", "tracks": [{"no": 1, "title": "海辺 (Instrumental)", "artist": "别的歌手", "length": 200}]},
    ],
}
candidate = {k: release[k] for k in ("id", "title", "artist", "date", "country", "labels", "catalogNo")}
candidate |= {"formats": ["CD"], "tracks": 4, "images": 0, "match": ""}

db = sqlite3.connect(sys.argv[1], timeout=10)
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S+00:00")
for provider, query, answer in (("mb-wish", "TEST-0001", candidate), ("mb-release-links", ID, release)):
    key = hashlib.sha256(f"{provider}\0{query}".encode()).hexdigest()
    db.execute(
        "INSERT INTO remote_searches (cache_key, provider, query, body, fetched_at) VALUES (?, ?, ?, ?, ?)",
        (key, provider, query, json.dumps({"candidates": [answer]}, ensure_ascii=False), now),
    )
db.commit()
