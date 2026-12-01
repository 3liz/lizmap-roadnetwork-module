# Lizmap road network module

[![Lint JS & CSS 🚨](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-js.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-js.yml)
[![Lint PHP 🚨](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-php.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/test-lint-php.yml)
[![Release 🚀](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/release.yml/badge.svg)](https://github.com/3liz/lizmap-roadnetwork-module/actions/workflows/release.yml)

Module for [Lizmap Web Client](https://github.com/3liz/lizmap-web-client), which adds in the map
the tools of the QGIS plugin [road network](https://github.com/3liz/qgis-road-network-plugin):
references of the roads (marker and abscissa), creation of geometries from references,
split and merge of the managed lines.

Compatibility: Lizmap Web Client 3.9 and 3.10.

**Work in progress**: see [PLAN.md](PLAN.md).

## Development

Linters:

```bash
# JavaScript and CSS (Node.js)
make eslint stylelint
# PHP: PHP-CS-Fixer (Docker) and PHPStan (Composer)
make php-cs-fixer phpstan
# All of them
make lint
```

## License

Mozilla Public License 2.0, see [LICENSE](LICENSE).
