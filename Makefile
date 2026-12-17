# LaunchPlay developer commands.
# Thin wrappers around the npm scripts in package.json. Run `make` or `make help` to list them.

NPM ?= npm
NODE ?= node

# Minimum Node.js version; keep in sync with .nvmrc and "engines" in package.json.
NODE_MIN := 22.13.0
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

# The electron package downloads its binary in a postinstall script. That step can be
# skipped or fail (old Node, network, --ignore-scripts), and electron-vite then dies with
# "Electron uninstall". Run the installer again whenever the binary is missing.
ELECTRON_DIR := node_modules/electron
.PHONY: electron
electron: node_modules/.package-lock.json
	@if [ ! -f $(ELECTRON_DIR)/path.txt ] || [ ! -d $(ELECTRON_DIR)/dist ]; then \
		echo "Electron binary is missing, downloading it..."; \
		$(NODE) $(ELECTRON_DIR)/install.js; \
	fi

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "; printf "Usage: make <target>\n\nTargets:\n"} \
		/^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.PHONY: install
install: check-node node_modules/.package-lock.json electron ## Install dependencies from the lockfile (npm ci)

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
lint: install ## Lint with oxlint, then type-check
	$(NPM) run lint
	$(NPM) run typecheck

.PHONY: test
test: install ## Run the Vitest suite
	$(NPM) test

.PHONY: test-watch
test-watch: install ## Run tests in watch mode
	$(NPM) run test:watch

.PHONY: check
check: lint test build ## Everything CI runs: lint, type-check, tests and build

.PHONY: icons
icons: install ## Regenerate app icons for all OSes from scripts/icons.mjs (build/, src/main/assets/)
	$(NPM) run icons

.PHONY: package
package: install ## Build installers for this OS into dist/ (macOS: dmg+zip, Windows: nsis, Linux: AppImage+tar.gz)
	$(NPM) run package

.PHONY: package-dir
package-dir: install ## Unpacked app for this OS in dist/, quicker for testing the packaged build
	$(NPM) run build
	npx electron-builder --dir --publish never

.PHONY: clean
clean: ## Remove build output (out/, dist/)
	rm -rf out dist

.PHONY: clean-deps
clean-deps: ## Remove node_modules
	rm -rf node_modules

.PHONY: distclean
distclean: clean clean-deps ## Remove build output and node_modules
