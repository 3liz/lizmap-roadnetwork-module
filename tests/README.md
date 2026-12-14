# Tests of the module

This directory contains the tests of the module, and a Docker stack to test it manually.
The presentation, the installation and the configuration of the module are in the [README](../README.md)
of the repository.

## Docker stack

The stack runs Lizmap Web Client, QGIS Server, PostgreSQL, Redis and nginx, with the module mounted
in Lizmap. Lizmap is available on http://127.0.0.1:9115.

The database structure, the test data and the Lizmap projects are created with the
[QGIS plugin road network](https://github.com/3liz/qgis-road-network-plugin), from its git repository,
which contains its test data. By default, `make run` clones the branch `main` of the plugin in
`lizmap/roadnetwork-plugin`, and updates it at each run. Another branch or tag can be used:

```bash
make run ROADNETWORK_PLUGIN_REF=0.8.2
```

To test changes of the plugin before pushing them, use a local clone of the plugin instead. Set its path in
`tests/.localconfig.mk` (not versioned), or in the environment:

```bash
echo "ROADNETWORK_PLUGIN_SRC=/path/to/qgis-road-network-plugin" > .localconfig.mk
```

Then:

```bash
make run
make install-module
make import-test-data
make import-lizmap-acl
make test
make e2e
```

* `make run LIZMAP_VERSION_TAG=3.10.0-rc.4` runs another version of Lizmap Web Client (3.9 by default).
* `make import-test-data` runs `scripts/import_test_data.py` in a QGIS Desktop container
  (`3liz/qgis-platform`). It can be run again, it replaces the data and the projects:
  * the database structure is created by the algorithm of the plugin, then the test data of the plugin
    are imported, with the demo managed objects of `sql/demo_objects.sql` (trees and safety barriers,
    editable in Lizmap) and the functions of the Lizmap actions (`docs/media/lizmap_get_data_example.sql`
    of the plugin, and `sql/query_to_geojson.sql` for the versions of the plugin before 0.8.3,
    whose example does not create this function);
  * the projects of the repository `tests` are created from the administration project of the plugin,
    without the group `Editing` (the editing sessions are used in QGIS), with the layers `markers` and `edges`
    displayed, the demo layers, the actions file of the plugin documentation, and different project variables:

    | Project | Project variables |
    |---------|-------------------|
    | `road_network_tests` | All the variables of the module, valid |
    | `road_network_invalid` | Invalid optional values, replaced by the default values |
    | `road_network_wrong_layer` | Edges layer which does not exist: the module is not used |
    | `road_network_no_module` | No variable: the module is not used |
    | `road_network_no_actions` | No Lizmap actions file: the module is not used |
    | `road_network_missing_actions` | Actions of the edges layer missing: the module is not used |

* `make import-lizmap-acl` gives the rights on the repository `tests`, and creates the users
  (the password is the login):
  * `viewer`, in the group `users`, without the right to use the tools;
  * `roaduser`, also in the group `roadnetwork_lizmap` created by the installer of the module,
    with the right to use the tools. The user `admin` is also in this group.
* `make test` runs the tests of `api/` with [uv](https://docs.astral.sh/uv/): they check the map page
  as anonymous, `viewer`, `roaduser` and `admin`. One test renames the functions `lizmap_get_data`
  and `query_to_geojson` during the test, with `docker compose exec`.
* `make e2e` runs the end-to-end tests of `e2e/` with [Playwright](https://playwright.dev/) and Chromium,
  as `roaduser` (in English and in French) and `viewer`: mini-dock and list of the roads, zoom on the references,
  references of a clicked point, hover tool, offset and side of the data in the editing form,
  and split and merge buttons in the popup of a safety barrier.
  The demo layers are published in WFS for these tests.
* `make docs-screenshots` takes the screenshots of the tools for the documentation of the plugin road network,
  in English and in French (`e2e/screenshots/`). They are written as JPEG images in `docs/media/lizmap`
  of the plugin, see `ROADNETWORK_PLUGIN_SRC`, or in the directory `DOCS_MEDIA_DIR`.
* `make ci` runs all these steps, it is used by the GitHub workflow `.github/workflows/tests.yml`,
  with Lizmap Web Client 3.9 and 3.10.
* ⚠️ `make clean` deletes the PostgreSQL volume, with all the data of the stack.

In the test stack only, the PostgreSQL role `lizmap` is superuser: the test data of the plugin are a dump
which disables the triggers of the tables.

## Manual tests

Once the stack is running with the module installed, the test data and the rights (see above),
open http://127.0.0.1:9115 and log in:

* `roaduser` (password `roaduser`): the tools are loaded,
* `viewer` (password `viewer`): the tools are not loaded,
* `admin` (password `admin`): the tools are loaded, and the Lizmap admin log shows the warnings of the module
  (*Administration* > *Logs*), for example for the projects `road_network_invalid` or `road_network_no_actions`.

Open the project `road_network_tests` of the repository `tests`. The mini-dock **Road network** opens with the map:

* type a road, a marker and an abscissa, for example `D100`, `1` and `100`, then click **Center**,
* click on the map to get the references of a point, or check the calculation on hover,
* edit a feature of the layer `demo_trees` or `demo_safety_barriers`: the section
  **Create the geometry from references** is added above the form, with the offset and the side of the data,
* click on a safety barrier: its popup has the buttons to split and merge the lines.

The JavaScript and CSS files of the module are mounted in the Lizmap container: after a change,
reload the map in the browser. After a change of the PHP code, of a template or of a locale file,
empty the cache of Lizmap: `docker compose exec lizmap /www/lizmap/install/clean_vartmp.sh`.
