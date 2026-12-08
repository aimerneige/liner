.PHONY: dev-server dev-web build test

GO ?= go

dev-server:            ## API on :8080 (reads server/.env)
	cd server && $(GO) run ./cmd/liner

dev-web:               ## Vite on :5173, proxying /api to :8080
	cd web && npm run dev

build:                 ## web/dist + server/liner
	cd web && npm ci && npm run build
	cd server && CGO_ENABLED=0 $(GO) build -o liner ./cmd/liner

test:
	cd server && $(GO) test ./...
	cd web && npx tsc -b && npm test
