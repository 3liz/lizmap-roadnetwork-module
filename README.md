# Lizmap road network module

[![Lint JS & CSS 🚨](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-js.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-js.yml)
[![Lint PHP 🚨](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-php.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-php.yml)
[![Tests 🎳](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/tests.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/tests.yml)
[![Release 🚀](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/release.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/release.yml)

Module for [Lizmap Web Client](https://github.com/3liz/lizmap-web-client), which adds in the map
the tools of the QGIS plugin [road network](https://github.com/3liz/qgis-road-network-plugin),
to work with **linear references** (road, marker, abscissa, offset and side) in the browser:

* a panel to get the references of a point of the map, or to zoom on the point of given references,
* the creation of the geometry of a feature from references, in the editing form,
* the split and the merge of the lines of the managed objects, from their popup.

The tools are described in the
[documentation of the plugin](https://docs.3liz.org/qgis-road-network-plugin/lizmap-web-client/).

Compatibility: Lizmap Web Client 3.9 and 3.10.

## Requirements

* A road graph created with the QGIS plugin road network, in a PostgreSQL database.
* A QGIS project published with Lizmap, with:
  * the layer `road_graph.edges`,
  * the layer `road_graph.roads`, published in WFS, with the fields `id`, `road_code` and a field to sort the roads,
  * for the split and merge tools, the line layers of the managed objects, editable in Lizmap.
    Their tables must be listed in the table `road_graph.managed_objects`.

The module runs its own queries, with the functions of the schema `road_graph` created by the plugin:
no Lizmap actions file (`<project>.qgs.action`) and no function `lizmap_get_data` are needed.
If the functions of the plugin are missing in the database of the edges layer, the tools are not loaded,
and the reason is written in the Lizmap admin log.

### Upgrade from the version 0.1

The actions of the plugin are no longer used. They can be removed from the file `<project>.qgs.action`:
`get_references_from_point`, `get_road_point_from_reference`, `get_road_substring_from_references`,
`get_edge_start_or_end_tip_from_references`, `split_line_by_point` and `merge_selected_lines`.
Delete the file if it has no other action. The functions `lizmap_get_data` and `query_to_geojson` can be deleted
from the database if no other Lizmap action uses them.

## Installation

### With Composer

Into `lizmap/my-packages`, create the file `composer.json` if it does not exist, by copying the file
`composer.json.dist`, and install the module with Composer:

```bash
cp -n lizmap/my-packages/composer.json.dist lizmap/my-packages/composer.json
composer require --working-dir=lizmap/my-packages "lizmap/lizmap-roadnetwork-module"
```

### Without Composer

Download the archive of the module from the
[releases](https://github.com/3liz/lizmap-roadnetwork-module/releases), and copy its directory `roadnetwork`
into the directory `lizmap/lizmap-modules/` of Lizmap Web Client.

### Launch the installer

```bash
php lizmap/install/configurator.php roadnetwork
php lizmap/install/installer.php
./lizmap/install/clean_vartmp.sh
./lizmap/install/set_rights.sh
```

The installer creates:

* the right **Use the road network tools in the map** (`roadnetwork.use`), in the group of rights *Road network*,
* the group of users **Road network Lizmap** (`roadnetwork_lizmap`), with this right. The user `admin` is added to it.

In the Lizmap administration, add the users to this group, or give the right to other groups.
The tools are only loaded for the users with this right.

### Upgrade the module

With Composer, give the new version: Composer does not go from a version 0.1 to a version 0.2 with `composer update`.

```bash
composer require --working-dir=lizmap/my-packages "lizmap/lizmap-roadnetwork-module:^0.2"
```

Without Composer, replace the directory `lizmap/lizmap-modules/roadnetwork` by the one of the new version.

Then launch the installer and empty the cache. Until it is done, the map pages may return an error.
The command `configurator.php` is not needed again.

```bash
php lizmap/install/installer.php
./lizmap/install/clean_vartmp.sh
./lizmap/install/set_rights.sh
```

The JavaScript and CSS files are read in the directory of the module: they do not have to be copied.
The installer changes the revision number of their URLs, so that the browsers load the new files.

With the Docker image of Lizmap Web Client, restart the container: it runs these commands.
If the PHP cache never checks the files (`opcache.validate_timestamps=0`), also restart PHP-FPM.

## Configuration

The module is configured with variables of the QGIS project (*Project properties* > *Variables*).
It is used only for the projects with the variable `road_network_edges_layer_id`.
The algorithm **Configure the project for Lizmap** of the QGIS plugin road network sets them
in the current project.

| Variable | Default value | Description |
|----------|---------------|-------------|
| `road_network_edges_layer_id` | | **Required.** QGIS ID of the edges layer, whose database is used for the queries |
| `road_network_roads_layer_name` | `roads` | Name of the roads layer, published in WFS, used to fill the list of roads |
| `road_network_roads_order_field` | `road_order` | Field of the roads layer used to sort the list of roads |
| `road_network_min_scale` | `50000` | Smallest scale denominator for the click and hover tools: at a smaller scale, the user must zoom in |
| `road_network_zoom_scale` | `2500` | Scale denominator used to zoom on the point found from the references: the closest scale of the map is used |
| `road_network_split_rights` | `createFeature,modifyGeometry` | Editing rights needed on a line layer to display the split button in its popup |
| `road_network_merge_rights` | `createFeature,modifyGeometry` | Editing rights needed on a line layer to display the merge button. Add `deleteFeature` to also require the right to delete features |

The editing rights are the capabilities of the layer in the Lizmap editing configuration, separated by commas:
`createFeature`, `modifyAttribute`, `modifyGeometry` and `deleteFeature`.

An invalid value is replaced by the default value, with a warning in the Lizmap admin log.

### Editing form

The road chosen in the references form, above the Lizmap editing form, is copied in the field `road_code`
of the editing form, if any. It is saved only if this field is editable, or hidden with the widget
*Hidden* of QGIS: Lizmap does not save a read-only field, for example a field not editable in QGIS,
or a field missing in the drag and drop form. With the QGIS plugin road network 0.9.1 or later,
the database replaces the road code of a feature by the closest road when its geometry moves away from its road.

## Web service

The script calls the web service of the module, at `index.php/roadnetwork/service/<method>`,
with the parameters `repository` and `project` in the URL, and the other ones in JSON.
It needs the right `roadnetwork.use`. The coordinates are in `EPSG:4326`.

| Method | Parameters | Response |
|--------|------------|----------|
| `references` | `wkt` (point), `road_code` (optional) | The point with its references |
| `point` | `road_code`, `marker_code`, `abscissa`, `offset`, `side` | The point of the references |
| `line` | `road_code`, `start_marker_code`, `start_abscissa`, `end_marker_code`, `end_abscissa`, `offset`, `side` | The line between the references |
| `tip` | `road_code`, `marker_code`, `abscissa`, `tip` (`start` or `end`), `type` (`edge` or `road`) | The start or end of the edge or of the road |
| `split` | `layer_id`, `feature_id`, `wkt` (point) | `status` (`success` or `error`) and `message` |
| `merge` | `layer_id`, `feature_id_a` (kept), `feature_id_b` (deleted) | `status` (`success` or `error`) and `message` |

The first four methods return a GeoJSON feature collection. The methods `split` and `merge` only accept `POST`,
and check that the layer is a line layer of the managed objects, the editing rights of the user on this layer
(see the variables above), and its filters by user or by polygon.
An error is returned with an HTTP status of 400 or more, and its message in the property `error`.

## Translations

The texts of the tools are in the files `roadnetwork/locales/<language>/dictionary.UTF-8.properties`,
in English and French. They are displayed in the language of the user interface of Lizmap.

The translations are done on [Transifex](https://app.transifex.com/3liz-1/road-network/),
in the project of the QGIS plugin road network (resources `lizmap-module-dictionary` and `lizmap-module-default`).
The English files are sent to Transifex by the CI, and the translations are downloaded before a release:

```bash
export TRANSIFEX_TOKEN=...
make transifex-pull
```

## Development

Linters:

```bash
# Keys of the texts used by the script and the template, in all the languages
make check-dictionary
# JavaScript and CSS (Node.js)
make eslint stylelint
# PHP: PHP-CS-Fixer and PHPStan (Docker)
make php-cs-fixer phpstan
# All of them
make lint
```

The tests run on a Docker stack with Lizmap Web Client, QGIS Server and the test data of the plugin:
see [tests/README.md](tests/README.md).

## License

Mozilla Public License 2.0, see [LICENSE](LICENSE).
