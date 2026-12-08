# LaunchPlay developer commands.
# Thin wrappers around the npm scripts in package.json. Run `make` or `make help` to list them.

NPM ?= npm
NODE ?= node

# Minimum Node.js version; keep in sync with .nvmrc and "engines" in package.json.
NODE_MIN := 22.12.0
# Exits non-zero when the running node is older than NODE_MIN.
NODE_VERSION_JS := const v = (s) => s.split(".").map(Number); \
	const [a, b, c] = v(process.versions.node), [x, y, z] = v("$(NODE_MIN)"); \
	process.exit(a !== x ? +(a < x) : b !== y ? +(b < y) : +(c < z))

.DEFAULT_GOAL := help

# Fail early with a clear hint when node is missing or too old.
.PHONY: check-node
check-node:
	@command -v $(NODE) >/dev/null 2>&1 || { \
		echo "Node.js not found. Install Node $(NODE_MIN)+, e.g. 'nvm install' in this folder." >&2; exit 1; }
	@$(NODE) -e '$(NODE_VERSION_JS)' || { \
		echo "Node.js $$($(NODE) -v) is too old: LaunchPlay needs $(NODE_MIN) or newer." >&2; \
		echo "Switch with: nvm install && nvm use   (reads .nvmrc)" >&2; \
		echo "If it still fails, another node may shadow it in PATH (e.g. a conda env): which node" >&2; \
		exit 1; }

# Reinstall dependencies only when the lockfile or package.json changes.
node_modules/.package-lock.json: package.json package-lock.json | check-node
	$(NPM) ci
	@touch $@

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "; printf "Usage: make <target>\n\nTargets:\n"} \
		/^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.PHONY: install
install: check-node node_modules/.package-lock.json ## Install dependencies from the lockfile (npm ci)

.PHONY: reinstall
reinstall: clean-deps install ## Remove node_modules and install from scratch

.PHONY: dev
dev: install ## Run Electron with hot reload
	$(NPM) run dev

.PHONY: run
run: dev ## Alias for dev

.PHONY: dev-mock
dev-mock: install ## Run Electron on the in-memory mock backend (no disk access)
	LAUNCHPLAY_MOCK=1 $(NPM) run dev

.PHONY: web
web: install ## Run the UI only, in a browser at http://localhost:5199
	$(NPM) run web

.PHONY: build
build: install ## Build main, preload and renderer into out/
	$(NPM) run build

.PHONY: preview
preview: build ## Run the production build in Electron
	$(NPM) run preview

.PHONY: typecheck
typecheck: install ## Type-check the project with tsc
	$(NPM) run typecheck

.PHONY: lint
lint: typecheck ## Static checks (currently: type-check only)

.PHONY: test
test: install ## Run tests (npm test if defined) and type-check
	$(NPM) test --if-present
	$(NPM) run typecheck

.PHONY: check
check: test build ## Everything CI should run: tests, type-check and build

.PHONY: clean
clean: ## Remove build output (out/, dist/)
	rm -rf out dist

.PHONY: clean-deps
clean-deps: ## Remove node_modules
	rm -rf node_modules

.PHONY: distclean
distclean: clean clean-deps ## Remove build output and node_modules
