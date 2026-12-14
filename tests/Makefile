SHELL = bash
.ONESHELL:
.PHONY: env test e2e docs-screenshots ci
#

LIZMAP_DIR=$(shell pwd)/lizmap

LIZMAP_USER_ID:=$(shell id -u)
LIZMAP_USER_GID:=$(shell id -g)

# Versions of Lizmap Web Client supported by the module: 3.9 and 3.10, see roadnetwork/module.xml
LIZMAP_VERSION_TAG:=3.9
QGIS_VERSION_TAG:=ltr-rc
POSTGIS_VERSION_TAG:=17-3

QGIS_MAP_WORKERS:=1

LIZMAP_PORT:=127.0.0.1:9115
OWS_PORT:=127.0.0.1:9116
LZMPGPORT:=127.0.0.1:9117

MODULE_SRC:=$(shell realpath ..)

# QGIS Desktop image used to create the test data with the QGIS plugin
QGIS_PLATFORM_TAG:=3.44

# QGIS plugin road network, used to create the database structure, the test data and the Lizmap project.
# Its test data are only in its git repository.
# * ROADNETWORK_PLUGIN_SRC set: path of a local clone of the plugin, to test changes of the plugin before pushing them.
#   Set it in the environment, or in tests/.localconfig.mk: ROADNETWORK_PLUGIN_SRC=/path/to/qgis-road-network-plugin
# * Otherwise: the branch or tag ROADNETWORK_PLUGIN_REF of the plugin repository is cloned in lizmap/roadnetwork-plugin.
-include .localconfig.mk
ROADNETWORK_PLUGIN_REPOSITORY?=https://github.com/3liz/qgis-road-network-plugin.git
ROADNETWORK_PLUGIN_REF?=main
ifeq ($(ROADNETWORK_PLUGIN_SRC),)
ROADNETWORK_PLUGIN_CLONE:=$(LIZMAP_DIR)/roadnetwork-plugin
ROADNETWORK_PLUGIN_SRC:=$(ROADNETWORK_PLUGIN_CLONE)
endif

# Name of the docker compose project: the containers and the PostgreSQL volume are shared by all the clones
# of the module using the same name, and 'make clean' deletes this volume
COMPOSE_PROJECT_NAME?=roadnetwork

main:
	@cat <<- EOF
		Commands:
			run:   initialize the environment and run the stack
			stop:  stop docker and remove the containers
			clean: reset the containers and remove the Lizmap configuration
			shell: open a shell in the Lizmap container
			install-plugins: install the QGIS Server plugins
			plugin-src: clone or update the plugin road network, if ROADNETWORK_PLUGIN_SRC is not set
			install-module: install the module in Lizmap
			import-test-data: create the database structure, the test data and the Lizmap projects
			import-lizmap-acl: rights and users of the tests
			test:  run the API tests of the module, on a running stack with the test data
			e2e:   run the end-to-end tests of the module with Playwright, on a running stack with the test data
			docs-screenshots: screenshots of the tools for the documentation of the plugin, in English and French
			ci:    run the stack, install the module, the test data and the rights, then run the tests

			Note: an environment file for docker compose is created at each 'run'.
			It allows to use the 'docker compose' commands without the Makefile
	EOF

dirs:
	@mkdir -p $(LIZMAP_DIR)/var/log/nginx \
		      $(LIZMAP_DIR)/var/nginx-cache \
		      $(LIZMAP_DIR)/qgis-server-plugins \
		      $*

env: dirs
	@cat <<- EOF > .env
		COMPOSE_PROJECT_NAME=$(COMPOSE_PROJECT_NAME)
		LIZMAP_DIR=$(LIZMAP_DIR)
		LIZMAP_USER_ID=$(LIZMAP_USER_ID)
		LIZMAP_USER_GID=$(LIZMAP_USER_GID)
		QGIS_MAP_WORKERS=$(QGIS_MAP_WORKERS)
		LIZMAP_PORT=$(LIZMAP_PORT)
		OWS_PORT=$(OWS_PORT)
		LZMPGPORT=$(LZMPGPORT)
		MODULE_SRC=$(MODULE_SRC)
		LIZMAP_VERSION_TAG=$(LIZMAP_VERSION_TAG)
		QGIS_VERSION_TAG=$(QGIS_VERSION_TAG)
		POSTGIS_VERSION_TAG=$(POSTGIS_VERSION_TAG)
		QGIS_PLATFORM_TAG=$(QGIS_PLATFORM_TAG)
		ROADNETWORK_PLUGIN_SRC=$(ROADNETWORK_PLUGIN_SRC)
		EOF

run: stop env install-plugins plugin-src
	# Wait for the healthchecks of the services: the stack is ready for install-module
	docker compose up -d --wait

plugin-src:
ifdef ROADNETWORK_PLUGIN_CLONE
	@echo "Plugin road network: $(ROADNETWORK_PLUGIN_REF) of $(ROADNETWORK_PLUGIN_REPOSITORY)"
	@if [ -d "$(ROADNETWORK_PLUGIN_CLONE)/.git" ]; then \
		git -C "$(ROADNETWORK_PLUGIN_CLONE)" fetch -q --depth 1 origin "$(ROADNETWORK_PLUGIN_REF)" && \
		git -C "$(ROADNETWORK_PLUGIN_CLONE)" checkout -q --detach FETCH_HEAD; \
	else \
		git clone -q --depth 1 --branch "$(ROADNETWORK_PLUGIN_REF)" "$(ROADNETWORK_PLUGIN_REPOSITORY)" "$(ROADNETWORK_PLUGIN_CLONE)"; \
	fi
	@git -C "$(ROADNETWORK_PLUGIN_CLONE)" log -1 --format="Plugin road network: commit %h %s"
else
	@echo "Plugin road network: local clone $(ROADNETWORK_PLUGIN_SRC)"
endif

stop:
	docker compose down || true

clean: stop
	docker compose down -v
	rm -rf $(LIZMAP_DIR)/www/*
	rm -rf $(LIZMAP_DIR)/var/*

# Pull images from github 3liz
pull:
	docker pull 3liz/lizmap-web-client:${LIZMAP_VERSION_TAG}
	docker pull 3liz/qgis-map-server:${QGIS_VERSION_TAG}
	docker pull 3liz/postgis:${POSTGIS_VERSION_TAG}
	docker pull 3liz/qgis-platform:${QGIS_PLATFORM_TAG}

shell:
	docker compose exec -u ${LIZMAP_USER_ID} lizmap /bin/sh -l

install-plugins: dirs
	@echo "Install QGIS server plugins"
	docker run \
		-u $(LIZMAP_USER_ID):$(LIZMAP_USER_GID) \
		--rm -i \
		-e QGSRV_SERVER_PLUGINPATH=/srv/plugins \
		-e QGIS_PLUGIN_MANAGER_SOURCES_FILE=/tmp/sources-plugin-manager.list \
		-e QGIS_PLUGIN_MANAGER_CACHE_DIR=/tmp/cache-plugin-manager \
		-v $(LIZMAP_DIR)/qgis-server-plugins:/srv/plugins \
		--entrypoint /bin/bash \
		3liz/qgis-map-server:$(QGIS_VERSION_TAG) \
		-c "
		    echo 'https://plugins.qgis.org/plugins/plugins.xml?qgis=[VERSION]' > /tmp/sources-plugin-manager.list
		    qgis-plugin-manager update
		    qgis-plugin-manager install 'Lizmap server'
		    qgis-plugin-manager install wfsOutputExtension
		    qgis-plugin-manager upgrade
		"

install-module:
	docker compose exec -u ${LIZMAP_USER_ID} lizmap php /www/lizmap/install/configurator.php roadnetwork
	docker compose exec -u ${LIZMAP_USER_ID} lizmap php /www/lizmap/install/installer.php -v --no-clean-temp
	docker compose exec lizmap /www/lizmap/install/clean_vartmp.sh

import-test-data: env
	@if [ ! -d "$(ROADNETWORK_PLUGIN_SRC)/roadnetwork" ]; then echo "No plugin in $(ROADNETWORK_PLUGIN_SRC): make plugin-src"; exit 1; fi
	docker compose --profile tools run --rm qgis-tools

import-lizmap-acl:
	@echo "View the repository tests and edit its layers"
	docker compose exec -u $(LIZMAP_USER_ID) lizmap /bin/sh -c ' \
		for group in __anonymous users admins roadnetwork_lizmap ; do \
			php lizmap/console.php acl2:add $$group "lizmap.repositories.view" tests ; \
			php lizmap/console.php acl2:add $$group "lizmap.tools.edition.use" tests ; \
		done'
	@echo "Add the user 'viewer', in the group 'users', without the right to use the road network tools"
	docker compose exec -u $(LIZMAP_USER_ID) lizmap /bin/sh -c ' \
		php lizmap/console.php jcommunity:user:create --no-error-if-exist viewer viewer@lizmap.local viewer ; \
		php lizmap/console.php acl2user:list | grep -q " viewer " || php lizmap/console.php acl2user:register viewer ; \
		php lizmap/console.php acl2user:list | grep " viewer " | grep -q " users " || php lizmap/console.php acl2user:addgroup viewer users'
	@echo "Add the user 'roaduser', in the groups 'users' and 'roadnetwork_lizmap', with the right to use the tools"
	docker compose exec -u $(LIZMAP_USER_ID) lizmap /bin/sh -c ' \
		php lizmap/console.php jcommunity:user:create --no-error-if-exist roaduser roaduser@lizmap.local roaduser ; \
		php lizmap/console.php acl2user:list | grep -q " roaduser " || php lizmap/console.php acl2user:register roaduser ; \
		php lizmap/console.php acl2user:list | grep " roaduser " | grep -q " users " || php lizmap/console.php acl2user:addgroup roaduser users ; \
		php lizmap/console.php acl2user:list | grep " roaduser " | grep -q " roadnetwork_lizmap " || php lizmap/console.php acl2user:addgroup roaduser roadnetwork_lizmap'

test:
	LIZMAP_URL=http://$(LIZMAP_PORT) uv run --no-project --with pytest --with requests pytest -v api

# End-to-end tests with Playwright and Chromium, on a running stack with the test data.
# On the CI, the system dependencies of Chromium are also installed: PLAYWRIGHT_INSTALL_OPTIONS=--with-deps
PLAYWRIGHT_INSTALL_OPTIONS?=
e2e:
	cd e2e
	npm ci
	npx playwright install $(PLAYWRIGHT_INSTALL_OPTIONS) chromium
	LIZMAP_URL=http://$(LIZMAP_PORT) npx playwright test --project=chromium

# Screenshots of the tools for the documentation of the plugin road network, in English and in French,
# on a running stack with the test data: written in the directory of the screenshots of Lizmap of the plugin
DOCS_MEDIA_DIR?=$(ROADNETWORK_PLUGIN_SRC)/docs/media/lizmap
docs-screenshots:
	cd e2e
	npm ci
	npx playwright install $(PLAYWRIGHT_INSTALL_OPTIONS) chromium
	LIZMAP_URL=http://$(LIZMAP_PORT) DOCS_MEDIA_DIR=$(DOCS_MEDIA_DIR) npx playwright test --project=screenshots

ci: run install-module import-test-data import-lizmap-acl test e2e
