FROM --platform=$BUILDPLATFORM node:26-slim AS web-builder
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")" \
    && pnpm install --frozen-lockfile
COPY web/ ./
COPY fixtures/ /src/fixtures/
RUN pnpm build

FROM --platform=$BUILDPLATFORM golang:1.27-bookworm AS go-builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/kb/ ./cmd/kb/
COPY internal/ ./internal/
ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath \
    -ldflags "-s -w -X main.buildVersion=${VERSION}" -o /out/kb ./cmd/kb \
    && install -d -o 65532 -g 65532 /out/data

FROM gcr.io/distroless/static-debian12:nonroot AS runtime
LABEL org.opencontainers.image.source="https://github.com/raiots/moling" \
      org.opencontainers.image.title="Moling" \
      org.opencontainers.image.description="Personal knowledge base server and web client"
WORKDIR /app
COPY --from=go-builder /out/kb /app/kb
COPY --from=web-builder /src/web/dist /app/web/dist
COPY fixtures/ /app/fixtures/
COPY --from=go-builder --chown=65532:65532 /out/data /data
ENV KB_SEED_DEMO=false KB_ADDR=0.0.0.0:8080 KB_DATA_DIR=/data KB_WEB_DIST_DIR=/app/web/dist KB_FIXTURES_DIR=/app/fixtures
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD ["/app/kb", "-healthcheck"]
ENTRYPOINT ["/app/kb"]
