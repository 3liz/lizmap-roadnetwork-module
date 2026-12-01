#!/usr/bin/env python3
"""Send the English locale files of the module to Transifex, and get back their translations.

Each Jelix locale file of roadnetwork/locales/en_US is a resource of the Transifex project of the QGIS plugin
road network, with the format of the Java properties files in UTF-8 (UNICODEPROPERTIES):
for example the file dictionary.UTF-8.properties is the resource lizmap-module-dictionary.

The translations are saved in the directory of the language, for example roadnetwork/locales/fr_FR,
only if enough strings are translated. They are versioned, since they are part of the module.

Usage, from the repository root, with the Transifex API token in the environment variable TRANSIFEX_TOKEN
or given with the option --transifex-token:

    python3 tools/transifex_locales.py push [--translations]
    python3 tools/transifex_locales.py pull [--minimum-translation 50]
    python3 tools/transifex_locales.py status
"""

import argparse
import os
import sys

from pathlib import Path

import requests

from transifex.api import transifex_api as tx
from transifex.api.jsonapi.exceptions import DoesNotExist

ROOT = Path(__file__).resolve().parent.parent
LOCALES = ROOT / "roadnetwork" / "locales"
SOURCE_LOCALE = "en_US"
SOURCE_LANGUAGE = "en"

# Transifex project, the same as the QGIS plugin road network
ORGANIZATION = "3liz-1"
PROJECT = "road-network"
FILE_FORMAT = "UNICODEPROPERTIES"

# Locale files of the module, by Transifex resource slug
RESOURCES = {
    "lizmap-module-dictionary": "dictionary.UTF-8.properties",
    "lizmap-module-default": "default.UTF-8.properties",
}

# Jelix locale of the Transifex languages without country: the others are given as language_COUNTRY
LOCALE_COUNTRIES = {"en": "US", "pt": "PT", "sv": "SE", "uk": "UA", "el": "GR", "cs": "CZ", "ja": "JP"}


def jelix_locale(language: str) -> str:
    """Get the Jelix locale of a Transifex language, for example fr_FR for fr.

    :param language: The Transifex language code, for example fr or pt_BR
    :return: The Jelix locale
    """
    if "_" in language:
        return language
    return f"{language}_{LOCALE_COUNTRIES.get(language, language.upper())}"


def get_project(token: str) -> tx.Project:
    """Get the Transifex project.

    :param token: The Transifex API token
    :return: The Transifex project
    """
    tx.setup(auth=token)
    organization = tx.Organization.get(slug=ORGANIZATION)
    return organization.fetch("projects").get(slug=PROJECT)


def get_resource(project: tx.Project, slug: str, create: bool = False) -> tx.Resource | None:
    """Get a resource of the project, created if asked and if it does not exist yet.

    :param project: The Transifex project
    :param slug: The slug of the resource
    :param create: True to create the resource if it does not exist
    :return: The resource, or None if it does not exist and is not created
    """
    try:
        return tx.Resource.get(project=project, slug=slug)
    except DoesNotExist:
        if not create:
            return None
    resource = tx.Resource.create(
        project=project,
        name=f"Lizmap module - {RESOURCES[slug]}",
        slug=slug,
        i18n_format=tx.I18nFormat(id=FILE_FORMAT),
    )
    print(f"Resource {slug} created")  # noqa: T201
    return resource


def translation_ratio(project: tx.Project, resource: tx.Resource) -> dict:
    """Get the percentage of translated strings of a resource, by language.

    :param project: The Transifex project
    :param resource: The resource
    :return: The percentage of each language code
    """
    ratios = {}
    for stat in tx.ResourceLanguageStats.filter(project=project, resource=resource):
        total = stat.attributes["total_strings"]
        translated = stat.attributes["translated_strings"]
        ratios[stat.id.partition(":l:")[2]] = 100 * translated / total if total else 0
    return ratios


def push(project: tx.Project, translations: bool) -> int:
    """Send the English locale files to Transifex, creating their resources if needed.

    :param project: The Transifex project
    :param translations: True to also send the existing translations of the module, for example the first time
    :return: The exit code
    """
    languages = {language.code: language for language in project.fetch("languages").all()}
    for slug, file_name in RESOURCES.items():
        resource = get_resource(project, slug, create=True)
        content = (LOCALES / SOURCE_LOCALE / file_name).read_text(encoding="utf-8")
        result = tx.ResourceStringsAsyncUpload.upload(content, resource=resource)
        print(f"{file_name}: {result}")  # noqa: T201
        if not translations:
            continue

        # Existing translations, for the languages of the project
        for code, language in languages.items():
            path = LOCALES / jelix_locale(code) / file_name
            if not path.exists():
                continue
            tx.ResourceTranslationsAsyncUpload.upload(
                path.read_text(encoding="utf-8"), resource=resource, language=language
            )
            print(f"{file_name}: {code} translations sent")  # noqa: T201
    return 0


def pull(project: tx.Project, minimum_translation: float) -> int:
    """Download the translations of the locale files, for each language of the project.

    :param project: The Transifex project
    :param minimum_translation: Minimum percentage of translated strings to download the translation of a file
    :return: The exit code
    """
    languages = list(project.fetch("languages").all())
    for slug, file_name in RESOURCES.items():
        resource = get_resource(project, slug)
        if resource is None:
            print(f"{file_name}: no resource, run the command push first", file=sys.stderr)  # noqa: T201
            continue
        ratios = translation_ratio(project, resource)
        for language in languages:
            ratio = ratios.get(language.code, 0)
            if ratio < minimum_translation:
                print(f"{file_name}: {language.code} {ratio:.0f} %, not downloaded")  # noqa: T201
                continue
            url = tx.ResourceTranslationsAsyncDownload.download(resource=resource, language=language)
            response = requests.get(url, timeout=60)
            response.raise_for_status()
            path = LOCALES / jelix_locale(language.code) / file_name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(response.content)
            print(f"{file_name}: {language.code} {ratio:.0f} % -> {path.relative_to(ROOT)}")  # noqa: T201
    return 0


def status(project: tx.Project) -> int:
    """Print the percentage of translated strings of each locale file and language.

    :param project: The Transifex project
    :return: The exit code
    """
    for slug, file_name in RESOURCES.items():
        resource = get_resource(project, slug)
        if resource is None:
            print(f"{file_name}: no resource")  # noqa: T201
            continue
        for language, ratio in sorted(translation_ratio(project, resource).items()):
            if language != SOURCE_LANGUAGE:
                print(f"{file_name}: {language} translated {ratio:.0f} %")  # noqa: T201
    return 0


def main() -> int:
    """Run the command given on the command line.

    :return: The exit code
    """
    parser = argparse.ArgumentParser(
        description="Translation of the locale files of the module with Transifex",
    )
    parser.add_argument("command", choices=("push", "pull", "status"))
    parser.add_argument("--transifex-token", default=os.environ.get("TRANSIFEX_TOKEN"))
    parser.add_argument(
        "--translations",
        action="store_true",
        help="push: also send the existing translations of the module",
    )
    parser.add_argument(
        "--minimum-translation",
        type=float,
        default=50,
        help="pull: minimum percentage of translated strings to download a file (default 50)",
    )
    args = parser.parse_args()
    if not args.transifex_token:
        parser.error("the Transifex API token is required: TRANSIFEX_TOKEN or --transifex-token")

    try:
        project = get_project(args.transifex_token)
    except DoesNotExist:
        print("The Transifex organization or project has not been found", file=sys.stderr)  # noqa: T201
        return 1
    if args.command == "push":
        return push(project, args.translations)
    if args.command == "pull":
        return pull(project, args.minimum_translation)
    return status(project)


if __name__ == "__main__":
    sys.exit(main())
