# Plan - Lizmap Web Client module for the road network

Module `lizmap-roadnetwork-module` (Jelix module `roadnetwork`), which loads in the Lizmap map page
the tools of the QGIS plugin [road network](https://github.com/3liz/qgis-road-network-plugin):
mini-dock of the references, editing helpers, split and merge buttons of the popup.

Today, the script `road_network.js`, its CSS and its CSV translation file are copied by hand in the
`media/js/<project>/` folder of each project, and the constants at the top of the script are edited by hand.

## Goals

* Load the JavaScript, the CSS and the translations only for the projects which use the road network,
  depending on QGIS project variables, like the module `lizmap-cadastre-module`.
* Configure the constants of the script with other project variables, instead of editing the script.
* Restrict the tool to the users having a Lizmap right.
* Compatibility: Lizmap Web Client **3.9.0 minimum, 3.10.\* maximum**.

## Decisions

| Subject | Decision |
|---------|----------|
| Source of the JavaScript | The module is the single source: `road_network.js` and `road_network.css` move from `docs/media/` of the plugin to `roadnetwork/www/`. The plugin documentation links to the module. |
| Mini-dock | Created by a PHP listener of the event `mapDockable` (`lizmapMapDockItem`), with a template, like the module cadastre. The JavaScript no longer calls `lizMap.addDock`. |
| Rights | New right `roadnetwork.use`, created by the installer. Without it, nothing is added to the map page. |
| Translations | Jelix locale file `roadnetwork/locales/<lang>/dictionary.UTF-8.properties`, read with `\Lizmap\App\LocalesLoader::getLocalesFrom()` and given to the JavaScript. The CSV file is removed. |

## Elements taken from the other modules

| Element | Source | What is reused |
|---------|--------|----------------|
| Loading JS / CSS / config | cadastre: `classes/cadastre.listener.php`, `classes/cadastreConfig.class.php` | Listener of `getMapAdditions`, project variables read with `$project->getCustomProjectVariables()`, files given with `jUrl::get('jelix~www:getfile', ...)`, config given with `jscode` |
| Dock | cadastre: `classes/cadastreDockable.listener.php` | Listener of `mapDockable`, `lizmapMapDockItem` with a template |
| Rights and installer | cadastre: `install/install.php` | `jAcl2DbManager::addSubjectGroup`, `addSubject`, group of users, `admin` added to the group |
| Dictionary for the JS | mapbuilder: `mapBuilder/controllers/default.classic.php` | Idea of a `dictionary.UTF-8.properties` given to the JS, but read with `LocalesLoader` instead of parsing the file by hand |
| Docker stack | mapbuilder and cadastre: `tests/docker-compose.yml`, `tests/Makefile` | PostGIS, LWC, QGIS Server, Redis, nginx; targets `run`, `stop`, `clean`, `pull`, `install-module`, `import-test-data`, `import-lizmap-acl`, `ci`; LWC version as a variable |
| QGIS Server plugins | mapbuilder: `tests/add-server-plugins.sh` | Plugin `lizmap_server` |
| API tests | cadastre: `tests/api` (pytest + requests, `conftest.py` with login) | Map page checks |
| E2E tests | mapbuilder: `tests/e2e` (Playwright 1.64.1, `playwright.config.js`, `auth.setup.js`, page objects) | Browser tests of the tool |
| CI | cadastre `tests.yml` (matrix of LWC versions), mapbuilder `test-lint-*.yml`, `release.yml` | Matrix `['3.9', '3.10']`, ESLint, Stylelint, PHP-CS-Fixer (same image as LWC), PHPStan, release with `3liz/changelog-release` |
| Packaging | cadastre and mapbuilder `composer.json` | `type: jelix-module`, `extra.jelix.modules`, `autoconfig-access-16` |
| Compatibility commits | mapbuilder `f036164`, import `9c1ea78` | Changes needed for LWC 3.10 |

## Repository structure

```
roadnetwork/
  module.xml                      # lizmap minversion 3.9.0, maxversion 3.10.*
  events.xml                      # listeners roadnetwork (getMapAdditions), roadnetworkDockable (mapDockable)
  classes/
    roadnetworkConfig.class.php   # reads and checks the project variables, null if the module is not used
    roadnetwork.listener.php      # js, css, jscode (config + dictionary)
    roadnetworkDockable.listener.php  # mini-dock
  templates/
    road_network_dock.tpl         # HTML of the mini-dock form, from addInterface() of the script
  install/
    install.php                   # right roadnetwork.use, group of users
  locales/
    en_US/default.UTF-8.properties     # rights labels, dock title, template texts
    en_US/dictionary.UTF-8.properties  # texts of the JavaScript
    fr_FR/...                          # same files in French
  www/
    road_network.js
    road_network.css
tests/
  docker-compose.yml, Makefile, .env, add-server-plugins.sh, README.md
  sql/                            # test database dump
  lizmap/instances/tests/         # test project, .cfg, actions file
  api/                            # pytest
  e2e/                            # Playwright
.github/workflows/
  tests.yml, test-lint-js.yml, test-lint-css.yml, test-lint-php.yml, release.yml
composer.json, package.json, eslint.config.mjs, stylelint.config.mjs, .php-cs-fixer.dist.php, phpstan.neon
Makefile, CHANGELOG.md, README.md, LICENSE
```

## Project variables

The module is used only if `road_network_edges_layer_id` is set and gives an existing layer of the project.
The other variables are optional: their default values are the current constants of the script.

| Variable | Constant of the script | Default value | Check |
|----------|------------------------|---------------|-------|
| `road_network_edges_layer_id` (required) | `ROAD_EDGES_LAYER_ID` | none | Existing layer |
| `road_network_roads_layer_name` | `ROAD_ROADS_LAYER_NAME` | `roads` | Existing layer, published in WFS |
| `road_network_roads_order_field` | `ROAD_ORDER_FIELD` | `road_order` | Not empty |
| `road_network_min_scale` | `ROAD_MIN_SCALE` | `50000` | Positive integer |
| `road_network_zoom_scale` | `ROAD_ZOOM_SCALE` | `2500` | Positive integer |
| `road_network_split_rights` | `ROAD_SPLIT_NEEDED_RIGHTS` | `createFeature,modifyGeometry` | Comma separated values among `createFeature`, `modifyAttribute`, `modifyGeometry`, `deleteFeature` |
| `road_network_merge_rights` | `ROAD_MERGE_NEEDED_RIGHTS` | `createFeature,modifyGeometry` | Same |

An invalid optional value is replaced by its default value, with a warning in the Lizmap log.

Later, in the QGIS plugin: the algorithm which creates the administration project can set these variables.

## Configuration given to the JavaScript

One global variable only, `roadNetworkConfig`, given with `jscode` by the listener `getMapAdditions`:

```js
var roadNetworkConfig = {
    edgesLayerId: 'edges_7df8a321_...',
    roadsLayerName: 'roads',
    orderField: 'road_order',
    minScale: 50000,
    zoomScale: 2500,
    splitRights: ['createFeature', 'modifyGeometry'],
    mergeRights: ['createFeature', 'modifyGeometry'],
    dict: { 'dock.title': 'Road network', ... }
};
```

Name collisions checked in LWC 3.9.13 and 3.10:

* **`lizDict` must not be used**: on the map page it is the dictionary of Lizmap itself
  (`view~translate`), overwriting it would break the interface. The mapbuilder can use it because
  it has its own page.
* No code of LWC uses `roadNetwork` or `roadnetwork`.
* The keys of the dictionary are in the bundle `roadnetwork~dictionary`: no collision with Lizmap
  or the other modules. Keys are prefixed by usage: `dock.*`, `form.*`, `edit.*`, `popup.*`, `message.*`.

## Translations

* `\Lizmap\App\LocalesLoader::getLocalesFrom('roadnetwork~dictionary', $locale)` exists in LWC 3.9.13 and 3.10
  (`lizmap/modules/lizmap/lib/App/LocalesLoader.php`). It returns all the keys of the file and handles
  comments, continued lines and `=` in the values.
* The English values are merged under the values of the user language, so that a missing key is displayed
  in English instead of being empty.
* The values are raw texts: the parameters `{road_code}` stay replaced by the function `tr()` of the script.
* `tr()` takes a key instead of the English text. The ~70 texts of the script are renamed, and the current CSV
  (columns `en`, `fr`) is converted by a script into the two `dictionary.UTF-8.properties` files.
* A check (lint script or test) fails if a key used in the JavaScript is missing in the English file,
  or if a key of the English file is missing in the French file.
* The functions `getTranslationFileUrl()`, `parseCsv()` and `loadTranslations()` are removed:
  the translations come with the page, without any request.

## Changes of the JavaScript

* The `CONFIGURATION` block reads `window.roadNetworkConfig`. Without it, the script does nothing:
  the module is the only way to load it.
* The mini-dock is not created by the script anymore: it uses the elements of the template.
  The opening of the mini-dock at the start (`document.querySelector('#mapmenu li.road_network ...').click()`)
  is kept if wanted.
* The script does not start twice if it is still copied in `media/js/` of a project (migration):
  global flag set at the first start.
* Check the dock events in both versions: the switching of the mini-docks is done with jQuery in 3.9
  and with native JS in 3.10 (`assets/src/legacy/map.js`).

## Tests

### Docker stack

* LWC version given by `LIZMAP_VERSION_TAG` (3.9 and 3.10 in the CI), QGIS Server LTR, PostGIS.
* Test database: SQL dump in `tests/sql`, with the schemas of the plugin (`road_graph`, function
  `lizmap_get_data`) and a small network (some roads, markers and managed objects). It is generated
  from the test data of the plugin by a `make` target of the plugin repository, so that the module
  does not need QGIS Desktop.
* Test project `road_network_tests.qgs` with its `.cfg`, its Lizmap actions file
  (from `docs/media/lizmap_action_file_example.json` of the plugin), the project variables,
  at least one print layout, and editable point and line layers with offset and side fields.
* Users: one with the right `roadnetwork.use`, one without it, plus anonymous.

### API tests (pytest)

* Configuration and mini-dock present for a user with the right, absent without the right and for anonymous.
* Nothing added for a project without `road_network_edges_layer_id`, or with a layer id which does not exist.
* Invalid optional values replaced by the default values.
* Dictionary complete in English and in French.
* URLs of the JS and CSS files respond.

### E2E tests (Playwright)

* The mini-dock is displayed and the list of roads is filled.
* Button `Center`: zoom on the point at the scale closest to 1:2,500.
* Click on the map: the references are filled in the form.
* Hover tool: deactivated when the mini-dock is closed.
* Editing form: the offset and side of the data are kept, also after the button Reset.
* Split and merge buttons of the popup, depending on the editing rights.
* Non-regression: opening the print tool with the mini-dock opened, with a measure of the duration
  and of the long tasks (problem reported by CD14 with LWC 3.9.13, not reproduced on the sandbox).

## Steps (one commit each)

1. Skeleton: `module.xml`, `events.xml`, `composer.json`, `README.md`, `CHANGELOG.md`, `LICENSE`,
   linters (ESLint, Stylelint, PHP-CS-Fixer, PHPStan) and their CI workflows.
2. `roadnetworkConfig`: reading and checks of the project variables; listener `getMapAdditions` (JS, CSS, config).
3. Right `roadnetwork.use`: installer, locales, checks in the listeners.
4. Listener `mapDockable`, template of the mini-dock, `default.UTF-8.properties`.
5. JavaScript: configuration from `roadNetworkConfig`, dictionary from `LocalesLoader` (conversion of the CSV,
   keys in `tr()`), mini-dock given by the PHP, no double start.
6. Docker stack, test database and project, API tests, CI workflow `tests.yml` with the matrix 3.9 / 3.10.
7. E2E tests with Playwright, including the print tool.
8. Documentation: README of the module (installation with Composer or the archive, variables, right),
   page "Lizmap Web Client" of the plugin documentation (installation with the module, migration from `media/js/`),
   removal of `road_network.js`, `.css` and `.csv` from `docs/media/` of the plugin.
9. Version 0.1.0.

## Open points

* Name of the GitHub repository and of the Jelix module id (`roadnetwork` or `roadnetwork@3liz.com`).
* Transifex for the locales of the module, like the plugin (resource of the same project or a new project).
* Possible later: the administration project of the plugin sets the project variables;
  a check in the module that the Lizmap actions file of the project exists.
