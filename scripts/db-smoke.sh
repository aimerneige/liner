#!/usr/bin/env bash
# Smoke-test Liner against a database provider.
#   scripts/db-smoke.sh <driver> <dsn> [navidrome_user] [navidrome_password]
# Starts the server on 127.0.0.1:8091, exercises upserts, pictures, ordering,
# accounts and settings, then stops it. Use an empty database. Requires a running Navidrome at $LINER_NAVIDROME_URL.
set -euo pipefail
DRIVER=$1
DSN=$2
USER_=${3:-admin}
PASS=${4:-linerdev} # at least 8 characters, it is also used for Liner
BIN=${LINER_BIN:-server/liner}
B=http://127.0.0.1:8091/api
JAR=$(mktemp)
LOG=$(mktemp)
DATA=$(mktemp -d)

# the Navidrome account doubles as Liner's first administrator
LINER_NAVIDROME_USER=$USER_ LINER_NAVIDROME_PASSWORD=$PASS LINER_ADMIN_USER=$USER_ LINER_ADMIN_PASSWORD=$PASS \
  LINER_ADDR=127.0.0.1:8091 LINER_DB_DRIVER=$DRIVER LINER_DB_DSN=$DSN LINER_DATA_DIR=$DATA LINER_WEB_DIR=/nonexistent "$BIN" >"$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true; rm -rf "$JAR" "$DATA"' EXIT
for _ in $(seq 1 50); do curl -sf $B/health >/dev/null && break; sleep 0.2; done
curl -sf $B/health >/dev/null || { echo "server did not start:"; cat "$LOG"; exit 1; }

fail() { echo "FAIL: $*"; cat "$LOG"; exit 1; }
json() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

curl -sf -c "$JAR" -X POST $B/auth/login -H 'Content-Type: application/json' \
  -d "{\"username\":\"$USER_\",\"password\":\"$PASS\"}" >/dev/null || fail login
AID=$(curl -sf -b "$JAR" "$B/albums?type=alphabeticalByName" | json 'd["albums"][0]["id"]')
SID=$(curl -sf -b "$JAR" "$B/albums/$AID" | json 'd["discs"][0]["tracks"][0]["id"]')

# metadata upsert twice
for c in '#112233' '#445566'; do
  curl -sf -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"color\":\"$c\",\"notes\":\"多字节 ✓\"}" "$B/albums/$AID/meta" >/dev/null || fail meta
done
[ "$(curl -sf -b "$JAR" "$B/albums/$AID" | json 'd["color"]+"|"+d["notes"]')" = '#445566|多字节 ✓' ] || fail "meta roundtrip"

# a release date and the digital mark, and the list sorted by it
curl -sf -b "$JAR" -X PUT -H 'Content-Type: application/json' -d '{"color":"#445566","notes":"多字节 ✓","year":1990,"releaseDate":"2099.1.6","digital":true}' "$B/albums/$AID/meta" >/dev/null || fail "release date"
[ "$(curl -sf -b "$JAR" "$B/albums?type=byReleaseDate&size=1" | json 'd["albums"][0]["id"]+" "+d["albums"][0]["releaseDate"]+" "+str(d["albums"][0]["year"])+" "+str(d["albums"][0]["digital"])')" = "$AID 2099-01-06 1990 True" ] || fail "sorted by release date"
[ "$(curl -sf -b "$JAR" "$B/albums?type=byYear&order=asc&size=1" | json 'd["albums"][0]["id"]')" = "$AID" ] || fail "sorted by year"

# picture (replaces previous cover)
IMG=$(mktemp --suffix=.png)
python3 - "$IMG" <<'EOF'
import struct, sys, zlib
def ch(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
raw = b''.join(b'\x00' + bytes([10, 200, 90]) * 300 for _ in range(300))
open(sys.argv[1], 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', 300, 300, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b''))
EOF
curl -sf -b "$JAR" -F kind=cover -F "file=@$IMG" "$B/albums/$AID/assets" >/dev/null || fail upload1
URL=$(curl -sf -b "$JAR" -F kind=cover -F "file=@$IMG" "$B/albums/$AID/assets" | json 'd["url"]') || fail upload2
[ "$(curl -sf -b "$JAR" "http://127.0.0.1:8091$URL" | cmp - "$IMG" && echo same)" = same ] || fail "picture roundtrip"
[ "$(curl -sf -b "$JAR" "$B/albums/$AID" | json 'len([a for a in d["assets"] if a["kind"]=="cover"])')" = 1 ] || fail "cover replaced"
[ "$(curl -sf -o /dev/null -w '%{content_type}' -b "$JAR" "http://127.0.0.1:8091$URL?size=100")" = image/jpeg ] || fail "smaller copy"
[ "$(find "$DATA/assets" -type f | wc -l)" = 1 ] || fail "picture files"

# avatar (replaces the previous one), then a saved setting
for _ in 1 2; do
  AV=$(curl -sf -b "$JAR" -X PUT -F "file=@$IMG" "$B/auth/me/avatar" | json 'd["avatarUrl"]') || fail avatar
done
[ "$(curl -sf -b "$JAR" "http://127.0.0.1:8091$AV" | cmp - "$IMG" && echo same)" = same ] || fail "avatar roundtrip"
[ "$(curl -sf -b "$JAR" "$B/users" | json 'd["users"][0]["avatarUrl"]')" = "$AV" ] || fail "user list"
curl -sf -b "$JAR" -X DELETE "$B/auth/me/avatar" >/dev/null || fail "avatar delete"
rm -f "$IMG"

# accounts: a read-only user reads but does not write, then is deleted
RJAR=$(mktemp)
curl -sf -b "$JAR" -H 'Content-Type: application/json' -d '{"username":"Smoke","password":"smoke-pass","role":"readonly"}' "$B/users" >/dev/null || fail "add user"
curl -sf -c "$RJAR" -H 'Content-Type: application/json' -d '{"username":"smoke","password":"smoke-pass"}' "$B/auth/login" >/dev/null || fail "reader login"
code() { curl -s -o /dev/null -w '%{http_code}' -b "$RJAR" "$@"; }
[ "$(code "$B/albums/$AID")" = 200 ] || fail "reader cannot read"
[ "$(code -X PUT -H 'Content-Type: application/json' -d '{"notes":"x"}' "$B/albums/$AID/meta")" = 403 ] || fail "reader can write"
curl -sf -b "$JAR" -X DELETE "$B/users?username=smoke" >/dev/null || fail "delete user"
[ "$(code "$B/auth/me")" = 401 ] || fail "deleted user still logged in"
rm -f "$RJAR"

for v in false true null; do
  curl -sf -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"value\":$v}" "$B/settings/switch/netease" >/dev/null || fail "setting $v"
done
[ "$(curl -sf -b "$JAR" "$B/settings" | json 'd["netease"]["saved"]')" = 'False' ] || fail "setting reset"

# booklet: add three, reverse order
for t in A B C; do curl -sf -b "$JAR" -F "title=$t" -F 'text=x' "$B/albums/$AID/booklet" >/dev/null || fail booklet; done
IDS=$(curl -sf -b "$JAR" "$B/albums/$AID" | json '",".join(str(p["id"]) for p in d["booklet"][::-1])')
ORDER=$(curl -sf -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"ids\":[$IDS]}" "$B/albums/$AID/booklet/order" | json '"".join(p["title"] for p in d["booklet"])')
[ "${ORDER: -3}" = CBA ] || fail "booklet order $ORDER"

# lyrics upsert twice with a large body
BIG=$(python3 -c "print('\\\\n'.join(f'[{i//60:02d}:{i%60:02d}.00]行 {i} ✓' for i in range(3000)))")
for o in 100 250; do
  curl -sf -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"content\":\"$BIG\",\"offsetMs\":$o,\"translation\":\"[00:00.00]译\"}" "$B/songs/$SID/lyrics" >/dev/null || fail lyrics
done
[ "$(curl -sf -b "$JAR" "$B/songs/$SID/lyrics" | json 'str(d["offsetMs"])+"|"+d["format"]+"|"+str(len(d["content"].splitlines()))')" = '250|lrc|3000' ] || fail "lyrics roundtrip"
# a translation by people and one by AI in the same language
curl -sf -b "$JAR" -X PUT -H 'Content-Type: application/json' -d '{"content":"[00:01.00]a","translations":[{"lang":"en","content":"ai","ai":true},{"lang":"en","content":"people"}]}' "$B/songs/$SID/lyrics" >/dev/null || fail "two translations"
[ "$(curl -sf -b "$JAR" "$B/songs/$SID/lyrics" | json '" ".join(t["content"] for t in d["translations"])')" = 'people ai' ] || fail "translations roundtrip"
curl -sf -b "$JAR" -X DELETE "$B/songs/$SID/lyrics" >/dev/null || fail "lyrics delete"
curl -sf -b "$JAR" -X POST $B/auth/logout >/dev/null
echo "OK: $DRIVER"
