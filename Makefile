SHELL := /bin/bash
.PHONY: setup dev test e2e build run reset-demo server

setup:
	go mod download
	cd web && pnpm install --frozen-lockfile && pnpm exec playwright install chromium --only-shell

server:
	go build -o bin/kb ./cmd/kb

dev: server
	@set -eu; \
	./bin/kb & api=$$!; \
	web/node_modules/.bin/vite web & ui=$$!; \
	trap 'kill "$$api" "$$ui" 2>/dev/null || true; wait' EXIT; \
	trap 'exit 130' INT TERM; \
	wait -n "$$api" "$$ui"

test:
	go vet ./...
	go test ./...
	cd web && pnpm lint && pnpm typecheck && pnpm test

e2e: build
	@set -eu; \
	data=$$(mktemp -d); \
	trap 'rm -rf -- "$$data"' EXIT; \
	cd web && KB_E2E_DATA_DIR="$$data" pnpm e2e

build: server
	cd web && pnpm build

run: build
	./bin/kb

reset-demo:
	@test ! -L .kb-data && ! test .kb-data -ef fixtures
	rm -f -- .kb-data/{draft,sample,wing-modes,sensor-grid,memo-1,memo-2,ai-inbox-1}.json \
		.kb-data/{approvals.jsonl,.seeded,.pending-batch}
