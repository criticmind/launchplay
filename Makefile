# LaunchPlay developer commands.
# Thin wrappers around the npm scripts in package.json. Run `make` or `make help` to list them.

NPM ?= npm

.DEFAULT_GOAL := help

# Reinstall dependencies only when the lockfile or package.json changes.
node_modules/.package-lock.json: package.json package-lock.json
	$(NPM) ci
	@touch $@

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "; printf "Usage: make <target>\n\nTargets:\n"} \
		/^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

.PHONY: install
install: node_modules/.package-lock.json ## Install dependencies from the lockfile (npm ci)

.PHONY: reinstall
reinstall: clean-deps install ## Remove node_modules and install from scratch

.PHONY: dev
dev: install ## Run Electron with hot reload
	$(NPM) run dev

.PHONY: run
run: dev ## Alias for dev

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
