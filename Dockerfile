# Both are built on the machine at hand, for whichever system the image is for.
# --- web client ---
FROM --platform=$BUILDPLATFORM node:24-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build && npm run compress

# --- server ---
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS server
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/liner ./cmd/liner

# --- runtime ---
FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata su-exec && adduser -D -H -u 1000 liner && mkdir /data && chown liner:liner /data
WORKDIR /app
COPY --from=server /out/liner /app/liner
COPY --from=web /src/web/dist /app/web
COPY docker/entrypoint.sh /app/entrypoint.sh
ENV LINER_ADDR=:8080 \
    LINER_WEB_DIR=/app/web \
    LINER_DB_DRIVER=sqlite \
    LINER_DB_DSN=/data/liner.db \
    LINER_DATA_DIR=/data \
    LINER_FONT_DIR=/fonts
VOLUME /data
EXPOSE 8080
# runs as root only long enough to fix /data ownership, then drops to PUID:PGID
ENTRYPOINT ["/app/entrypoint.sh"]
