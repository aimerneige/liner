#!/usr/bin/env bash
# Browser tests against a throwaway Navidrome and Liner.
#
#   scripts/e2e.sh                    # all that need no internet
#   scripts/e2e.sh settings cabinet   # only these (names in web/e2e/)
#   THEME=light scripts/e2e.sh shots  # in the light theme
#   scripts/e2e.sh artists covers     # also ask Deezer and iTunes for pictures
#   scripts/e2e.sh release            # also ask MusicBrainz and the Cover Art Archive
#   MUSIC=... ART=... scripts/e2e.sh readme   # the README's pictures, see scripts/readme-library.py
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
[ ${#TESTS[@]} -gt 0 ] || TESTS=(cabinet-fixture sideways-fixture prints-fixture booklet-fixture lyrics-display-fixture ktv-fixture idle-fixture settings shots mobile cabinet boxset packaging originals restore extras picture-copies prints styles dock visuals vinyl cd tape offset alac artist-refresh album-info song-titles artist-split artist-names editions library-links controls sleeve-hover disc-pick drawer lyric-seek lyric-preview auto-lyrics ai-translation romaji timing fonts fontlang photos stats jobs digest remote audio-chain locales tags import incoming folder-pictures stale-build pwa downloads collection ios-audio playback)
ND_PORT=${ND_PORT:-24533} ND2_PORT=${ND2_PORT:-24534} ND3_PORT=${ND3_PORT:-24535} ND4_PORT=${ND4_PORT:-24536} LINER_PORT=${LINER_PORT:-28080}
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
  docker rm -f "$TAG-nd" "$TAG-nd2" "$TAG-nd3" "$TAG-nd4" "$TAG-pw" >/dev/null 2>&1 || true
  [ ! -d "$WORK/scans-music" ] || chmod -R u+w "$WORK/scans-music"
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
[ -n "${MUSIC:-}" ] || python3 scripts/gen-test-library.py dev/music # writes only what is missing
# rootless Docker already maps container root to us; rootful needs --user
USER_ARG=(--user "$(id -u):$(id -g)")
docker info --format '{{.SecurityOptions}}' | grep -q rootless && USER_ARG=()
scanned() {
  curl -s "$1/rest/getAlbumList2?u=admin&p=$PASS&v=1.16.1&c=e2e&f=json&type=newest&size=500" |
    python3 -c 'import json,sys; print(len(json.load(sys.stdin)["subsonic-response"].get("albumList2",{}).get("album",[])))' 2>/dev/null || echo 0
}
start_navidrome() { # name, port, music folder
  local url=http://127.0.0.1:$2 n=0 m
  mkdir -p "$WORK/$1"
  docker run -d --name "$TAG-$1" "${USER_ARG[@]}" -p "127.0.0.1:$2:4533" -e ND_DEVAUTOCREATEADMINPASSWORD="$PASS" \
    -e ND_LOGLEVEL=warn -v "$3:/music:ro,z" -v "$WORK/$1:/data:z" deluan/navidrome:latest >/dev/null
  wait_http "$url/ping"
  # done once the number of albums stops growing
  for _ in $(seq 1 120); do
    sleep 1
    m=$(scanned "$url")
    [ "$m" -gt 0 ] && [ "$m" = "$n" ] && break
    n=$m
  done
  [ "$n" -gt 0 ] || { echo "navidrome found no albums"; docker logs --tail 20 "$TAG-$1"; exit 1; }
  echo "$n albums"
}
ND=http://127.0.0.1:$ND_PORT
start_navidrome nd "$ND_PORT" "${MUSIC:-$ROOT/dev/music}"
if [[ " ${TESTS[*]} " == *" library-links "* ]]; then
  # the same music on another server, with one album renamed and one missing
  python3 scripts/gen-test-library.py "$WORK/music2" --moved >/dev/null
  start_navidrome nd2 "$ND2_PORT" "$WORK/music2"
fi

if [[ " ${TESTS[*]} " == *" artist-names "* ]]; then
  python3 scripts/gen-test-library.py "$WORK/music3" --names >/dev/null
  start_navidrome nd3 "$ND3_PORT" "$WORK/music3"
fi

if [[ " ${TESTS[*]} " == *" editions "* ]]; then
  python3 scripts/gen-test-library.py "$WORK/music4" --editions >/dev/null
  start_navidrome nd4 "$ND4_PORT" "$WORK/music4"
fi

if [[ " ${TESTS[*]} " == *" fonts "* ]]; then
  # a family with four faces for the server's font folder, from the Playwright image
  mkdir -p "$WORK/fonts"
  docker run --rm "${USER_ARG[@]}" -v "$WORK/fonts:/f:z" "$IMAGE" sh -c 'cp /usr/share/fonts/opentype/tlwg/Loma*.otf /f/'
fi

FAILED=()
for t in "${TESTS[@]}"; do
  log "$t"
  rm -rf "${OUT:?}/$t" && mkdir -p "$OUT/$t"
  # settings.mjs goes through the first-run setup itself
  PRESET=(LINER_ADMIN_USER=admin LINER_ADMIN_PASSWORD="$PASS" LINER_NAVIDROME_USER=admin LINER_NAVIDROME_PASSWORD="$PASS")
  [ "$t" != settings ] || PRESET=()
  # these write into a copy of the library, never into dev/music
  if [ "$t" = tags ] || [ "$t" = import ] || [ "$t" = incoming ]; then
    rm -rf "$WORK/tags-music" && cp -r dev/music "$WORK/tags-music"
    PRESET+=(LINER_MUSIC_DIR="$WORK/tags-music")
  fi
  if [ "$t" = folder-pictures ]; then
    # scans beside the music, in a folder Liner may only read
    cp -r dev/music "$WORK/scans-music"
    d=$WORK/scans-music/周杰倫/范特西/Scans
    mkdir -p "$d/BOX SCAN"
    cp docs/images/jewel-case.jpg "$d/2.jpg"
    cp docs/images/fanart-settings.png "$d/10.png"
    cp docs/images/cd-player.jpg "$d/BOX SCAN/1.jpg"
    chmod -R a-w "$WORK/scans-music"
    PRESET+=(LINER_MUSIC_DIR="$WORK/scans-music")
  fi
  url=$ND
  [ "$t" != artist-names ] || url=http://127.0.0.1:$ND3_PORT
  [ "$t" != editions ] || url=http://127.0.0.1:$ND4_PORT
  case $t in
    *-fixture) ;; # brings its own server; LINER_API below keeps it off a real Liner on this machine
    *)
      (cd "$WORK" && exec env "${PRESET[@]}" LINER_ADDR="127.0.0.1:$LINER_PORT" LINER_NAVIDROME_URL="$url" \
        LINER_AUTO_LYRICS=false LINER_DB_DRIVER=sqlite LINER_DB_DSN="$WORK/$t.db" LINER_FONT_DIR="$WORK/fonts" LINER_WEB_DIR="$ROOT/web/dist" ./liner) >"$OUT/$t/liner.log" 2>&1 &
      LINER_PID=$!
      wait_http "http://127.0.0.1:$LINER_PORT/api/health"
      kill -0 "$LINER_PID" 2>/dev/null || { echo "liner did not start:"; tail "$OUT/$t/liner.log"; exit 1; }
      # what MusicBrainz would answer, so that it need not be asked
      [ "$t" != incoming ] || python3 scripts/e2e-release.py "$WORK/$t.db"
      ;;
  esac
  if timeout -k 10 400 docker run --rm --name "$TAG-pw" --network host "${USER_ARG[@]}" -e HOME=/tmp \
    -e LINER_URL="http://127.0.0.1:$LINER_PORT" -e LINER_USER=admin -e LINER_PASS="$PASS" -e THEME="${THEME:-dark}" \
    -e LINER_API="http://127.0.0.1:$LINER_PORT" -e ND_URL="$ND" -e ND2_URL="http://127.0.0.1:$ND2_PORT" -e ND_USER=admin -e ND_PASS="$PASS" \
    ${ART:+-v "$ART:/art:ro,z"} -v "$ROOT/web:/w:z" -v "$OUT/$t:/out:z" -w /w "$IMAGE" node "e2e/$t.mjs" /out >"$OUT/$t/test.log" 2>&1; then
    echo "ok"
  else
    echo "FAILED:"; tail -15 "$OUT/$t/test.log"; FAILED+=("$t")
    docker rm -f "$TAG-pw" >/dev/null 2>&1 || true
  fi
  stop_liner
done

log "${#FAILED[@]} of ${#TESTS[@]} failed${FAILED[*]:+: ${FAILED[*]}} (screenshots and logs in dev/e2e)"
[ ${#FAILED[@]} -eq 0 ]
