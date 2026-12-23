SHELL := /bin/bash
.PHONY: setup dev test e2e build run reset-demo server check-lines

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

check-lines:
	@set -eu; \
	test "$$(wc -l < AGENTS.md)" -le 200 || { echo "AGENTS.md 超过 200 行"; exit 1; }; \
	find cmd internal web/src \( \( -name '*.go' ! -name '*_test.go' \) -o -name '*.css' \) | \
	while IFS= read -r f; do \
		n=$$(awk 'NF' "$$f" | wc -l); \
		if [ "$$n" -gt 500 ]; then echo "$$f 非空行 $$n 超过 500 行上限"; exit 1; fi; \
	done

test: check-lines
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
		.kb-data/{approvals.jsonl,.seeded,.deleted-draft,.deleted-sample,.pending-batch}
