#!/usr/bin/env bash
# Browser tests against a throwaway Navidrome and Liner.
#
#   scripts/e2e.sh                    # all that need no internet
#   scripts/e2e.sh settings cabinet   # only these (names in web/e2e/)
#   THEME=light scripts/e2e.sh shots  # in the light theme
#   scripts/e2e.sh artists covers     # also ask Deezer and iTunes for pictures
#
# Builds Liner and the web client, generates the test library in dev/music if
# missing, and runs the scripts in the Playwright image (the host needs no
# browser). Every script gets a fresh Liner database. Screenshots and logs go
# to dev/e2e/<name>/. Needs go (or GO=...), node_modules in web/ and Docker.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
GO=${GO:-go}
TESTS=("$@")
[ ${#TESTS[@]} -gt 0 ] || TESTS=(cabinet-fixture sideways-fixture settings shots cabinet packaging styles offset alac artist-refresh song-titles artist-split)
ND_PORT=${ND_PORT:-24533} LINER_PORT=${LINER_PORT:-28080}
PASS=$(head -c 18 /dev/urandom | base64 | tr -dc A-Za-z0-9)
VERSION=$(node -p "require('./web/node_modules/@playwright/test/package.json').version")
IMAGE=mcr.microsoft.com/playwright:v$VERSION-noble
TAG=liner-e2e-$$
OUT=$ROOT/dev/e2e
WORK=$(mktemp -d)

for t in "${TESTS[@]}"; do
  [ -f "web/e2e/$t.mjs" ] && [ "$t" != lib ] || { echo "no such test: $t"; exit 2; }
done

LINER_PID=
stop_liner() {
  [ -z "$LINER_PID" ] || { kill "$LINER_PID" 2>/dev/null && wait "$LINER_PID" 2>/dev/null; } || true
  LINER_PID=
}
cleanup() {
  stop_liner
  docker rm -f "$TAG-nd" "$TAG-pw" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

log() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
wait_http() {
  for _ in $(seq 1 120); do curl -sf "$1" >/dev/null && return; sleep 0.5; done
  echo "no answer from $1"; return 1
}

log "build"
(cd server && CGO_ENABLED=0 "$GO" build -o "$WORK/liner" ./cmd/liner)
(cd web && npx tsc -b && npx vite build --logLevel error)

log "navidrome"
python3 scripts/gen-test-library.py dev/music # writes only what is missing
# rootless Docker already maps container root to us; rootful needs --user
USER_ARG=(--user "$(id -u):$(id -g)")
docker info --format '{{.SecurityOptions}}' | grep -q rootless && USER_ARG=()
mkdir -p "$WORK/nd"
docker run -d --name "$TAG-nd" "${USER_ARG[@]}" -p "127.0.0.1:$ND_PORT:4533" -e ND_DEVAUTOCREATEADMINPASSWORD="$PASS" \
  -e ND_LOGLEVEL=warn -v "$ROOT/dev/music:/music:ro,z" -v "$WORK/nd:/data:z" deluan/navidrome:latest >/dev/null
ND=http://127.0.0.1:$ND_PORT
wait_http "$ND/ping"
scanned() {
  curl -s "$ND/rest/getAlbumList2?u=admin&p=$PASS&v=1.16.1&c=e2e&f=json&type=newest&size=500" |
    python3 -c 'import json,sys; print(len(json.load(sys.stdin)["subsonic-response"].get("albumList2",{}).get("album",[])))' 2>/dev/null || echo 0
}
# done once the number of albums stops growing
N=0
for _ in $(seq 1 120); do
  sleep 1
  M=$(scanned)
  [ "$M" -gt 0 ] && [ "$M" = "$N" ] && break
  N=$M
done
[ "$N" -gt 0 ] || { echo "navidrome found no albums"; docker logs --tail 20 "$TAG-nd"; exit 1; }
echo "$N albums"

FAILED=()
for t in "${TESTS[@]}"; do
  log "$t"
  rm -rf "${OUT:?}/$t" && mkdir -p "$OUT/$t"
  # settings.mjs goes through the first-run setup itself
  PRESET=(LINER_ADMIN_USER=admin LINER_ADMIN_PASSWORD="$PASS" LINER_NAVIDROME_USER=admin LINER_NAVIDROME_PASSWORD="$PASS")
  [ "$t" != settings ] || PRESET=()
  case $t in
    *-fixture) ;; # brings its own server
    *)
      (cd "$WORK" && exec env "${PRESET[@]}" LINER_ADDR="127.0.0.1:$LINER_PORT" LINER_NAVIDROME_URL="$ND" \
        LINER_DB_DRIVER=sqlite LINER_DB_DSN="$WORK/$t.db" LINER_WEB_DIR="$ROOT/web/dist" ./liner) >"$OUT/$t/liner.log" 2>&1 &
      LINER_PID=$!
      wait_http "http://127.0.0.1:$LINER_PORT/api/health"
      kill -0 "$LINER_PID" 2>/dev/null || { echo "liner did not start:"; tail "$OUT/$t/liner.log"; exit 1; }
      ;;
  esac
  if timeout -k 10 400 docker run --rm --name "$TAG-pw" --network host "${USER_ARG[@]}" -e HOME=/tmp \
    -e LINER_URL="http://127.0.0.1:$LINER_PORT" -e LINER_USER=admin -e LINER_PASS="$PASS" -e THEME="${THEME:-dark}" \
    -e ND_URL="$ND" -e ND_USER=admin -e ND_PASS="$PASS" \
    -v "$ROOT/web:/w:z" -v "$OUT/$t:/out:z" -w /w "$IMAGE" node "e2e/$t.mjs" /out >"$OUT/$t/test.log" 2>&1; then
    echo "ok"
  else
    echo "FAILED:"; tail -15 "$OUT/$t/test.log"; FAILED+=("$t")
    docker rm -f "$TAG-pw" >/dev/null 2>&1 || true
  fi
  stop_liner
done

log "${#FAILED[@]} of ${#TESTS[@]} failed${FAILED[*]:+: ${FAILED[*]}} (screenshots and logs in dev/e2e)"
[ ${#FAILED[@]} -eq 0 ]
