SHELL := /bin/bash
VERSION ?= dev
RELEASE_DIR ?= bin/release
.PHONY: setup dev test e2e build run reset-demo server cli check-lines ci release-check release-artifacts

setup:
	go mod download
	cd web && pnpm install --frozen-lockfile && pnpm exec playwright install chromium --only-shell

server:
	go build -o bin/kb ./cmd/kb

cli:
	go build -o bin/moling ./cmd/moling

dev: server
	@set -eu; \
	./bin/kb & api=$$!; \
	web/node_modules/.bin/vite web & ui=$$!; \
	trap 'kill "$$api" "$$ui" 2>/dev/null || true; wait' EXIT; \
	trap 'exit 130' INT TERM; \
	wait -n "$$api" "$$ui"

check-lines:
	bash scripts/check-guardrails.sh

test: check-lines
	go vet ./...
	go test $(GO_TEST_FLAGS) ./...
	cd web && pnpm lint && pnpm typecheck && pnpm deadcode && pnpm test

ci:
	$(MAKE) test GO_TEST_FLAGS="-race -count=1"
	$(MAKE) e2e
	@echo "CI passed. Guardrails, Go race and compatibility tests, frontend checks, production build, and browser tests completed."

release-artifacts:
	scripts/build-release.sh "$(VERSION)" "$(RELEASE_DIR)"

release-check: ci
	@echo "Retesting the release workflow with the same production build and a fresh data directory."
	$(call run_e2e,tests/e2e/release.spec.ts)
	@echo "Release checks passed. Assets match, data and theme survived restart, and no browser errors or horizontal overflow occurred at 375, 768, or 1440 px."

e2e: build
	$(call run_e2e)

define run_e2e
	@set -eu; \
	data=$$(mktemp -d); \
	trap 'rm -rf -- "$$data"' EXIT; \
	cd web && KB_E2E_DATA_DIR="$$data" pnpm e2e $(1) $(PLAYWRIGHT_ARGS)
endef

build: server cli
	cd web && pnpm build

run: build
	./bin/kb

reset-demo:
	@test ! -L .kb-data && ! test .kb-data -ef fixtures
	rm -f -- .kb-data/{draft,sample,wing-modes,sensor-grid,memo-1,memo-2,ai-inbox-1}.json \
		.kb-data/{approvals.jsonl,changesets.json,.seeded,.pending-batch}
