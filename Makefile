SHELL = bash
.PHONY: lint check-dictionary eslint eslint-fix stylelint stylelint-fix php-cs-fixer php-cs-fixer-fix phpstan

# Same version of PHP-CS-Fixer as Lizmap Web Client, it must match the one of .github/workflows/test-lint-php.yml
PHP_CS_FIXER_IMAGE=ghcr.io/php-cs-fixer/php-cs-fixer:3.69-php8.1

# All the linters
lint: check-dictionary eslint stylelint php-cs-fixer phpstan

# Keys of the texts used by the script and the template, in all the languages
check-dictionary:
	python3 tests/check_dictionary.py

node_modules: package.json
	npm install
	@touch node_modules

eslint: node_modules
	npm run eslint-check

eslint-fix: node_modules
	npm run eslint-fix

stylelint: node_modules
	npm run stylelint-check

stylelint-fix: node_modules
	npm run stylelint-fix

php-cs-fixer:
	docker run --rm -u $(shell id -u):$(shell id -g) -w=/app -v ${PWD}:/app $(PHP_CS_FIXER_IMAGE) \
		check --allow-risky=yes --diff

php-cs-fixer-fix:
	docker run --rm -u $(shell id -u):$(shell id -g) -w=/app -v ${PWD}:/app $(PHP_CS_FIXER_IMAGE) \
		fix --allow-risky=yes

# Composer in Docker, so that the PHP version does not depend on the computer
COMPOSER=docker run --rm -u $(shell id -u):$(shell id -g) -v ${PWD}:/app -w /app -e COMPOSER_HOME=/tmp composer:2

vendor: composer.json
	$(COMPOSER) install --no-interaction
	@touch vendor

# PHPStan needs at least one PHP file in the module
phpstan: vendor
	@if [ -n "$$(find roadnetwork -name '*.php' -print -quit)" ]; then \
		$(COMPOSER) phpstan; \
	else \
		echo "No PHP file to analyse"; \
	fi
