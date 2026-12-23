# Run `just` to list the recipes.
# go, also when it is only installed in ~/.local/go

export PATH := env("PATH") + ":" + home_directory() / ".local/go/bin"

[private]
default:
    @just --list

# API on :8080 (reads server/.env)
[working-directory('server')]
dev-server:
    go run ./cmd/liner

# Vite on :5173, proxying /api to :8080
[working-directory('web')]
dev-web:
    npm run dev

# build web/dist and server/liner
build:
    cd web && npm ci && npm run build && npm run compress
    cd server && CGO_ENABLED=0 go build -o liner ./cmd/liner

# go vet + go test + tsc + vitest
test:
    cd server && go vet ./... && go test ./...
    cd web && npx tsc -b && npm test

# go test with the race detector, which needs a C compiler; takes minutes
[working-directory('server')]
test-race:
    CGO_ENABLED=1 go test -race ./...

# run the desktop client from the working copy
[working-directory('desktop')]
desktop: _desktop-web
    npm ci
    npm start

# installers for this system in desktop/release (or e.g. `just desktop-package --linux deb`)
[working-directory('desktop')]
desktop-package *args: _desktop-web
    npm ci
    npm run package -- {{ args }}

# drive the desktop client like a new user; an executable tries a packaged one
[working-directory('desktop')]
desktop-smoke *executable:
    npm run compile
    npm run smoke -- {{ executable }}

_desktop-web:
    cd web && npm ci && npm run build

# browser tests in throwaway containers: all, or only the named ones
e2e *tests:
    scripts/e2e.sh {{ tests }}

# read / write check against a database: sqlite, postgres or mysql (needs server/liner)
db-smoke driver dsn user="admin" password="linerdev":
    scripts/db-smoke.sh {{ quote(driver) }} {{ quote(dsn) }} {{ quote(user) }} {{ quote(password) }}

# load test with every database, for a dedicated machine (ALBUMS, DURATION, LEVELS, DRIVERS)
loadtest:
    scripts/loadtest.sh
