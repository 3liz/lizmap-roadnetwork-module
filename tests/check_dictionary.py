"""Check the texts of the script road_network.js and of the mini-dock template.

* every key used by the script with tr('key') or in ROAD_MERGE_LINES_BUTTONS exists in the English dictionary,
* every key used by the template with {@roadnetwork~dictionary.key@} exists in the English dictionary,
* the other languages have the same keys as English.

Usage: python3 tests/check_dictionary.py (from the root of the repository). The exit code is 1 on error.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULE = ROOT / "roadnetwork"
ENGLISH = "en_US"


def read_keys(path: Path) -> set[str]:
    """Read the keys of a Jelix properties file, without the comments and the continued lines.

    :param path: The properties file
    :return: The keys of the file
    """
    keys = set()
    continued = False
    for line in path.read_text(encoding="utf-8").splitlines():
        # Line continuing the value of the previous one
        if continued:
            continued = line.endswith("\\")
            continue
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        keys.add(stripped.split("=", 1)[0].strip())
        continued = line.endswith("\\")
    return keys


def used_keys() -> dict[str, set[str]]:
    """Get the keys used by the script and by the template.

    :return: The keys, by file name
    """
    script = (MODULE / "www" / "road_network.js").read_text(encoding="utf-8")
    template = (MODULE / "templates" / "road_network_dock.tpl").read_text(encoding="utf-8")
    return {
        "road_network.js": set(re.findall(r"\btr\('([a-z][a-z0-9_.]*\.[a-z0-9_.]+)'", script))
        | set(re.findall(r"'(?:text|title)': '([a-z][a-z0-9_.]*)'", script)),
        "road_network_dock.tpl": set(re.findall(r"\{@roadnetwork~dictionary\.([a-z0-9_.]+)@\}", template)),
    }


def main() -> int:
    """Check the dictionary files and print the errors.

    :return: The exit code, 1 if an error is found
    """
    errors = []
    locales = sorted((MODULE / "locales").glob("*/dictionary.UTF-8.properties"))
    keys_by_locale = {path.parent.name: read_keys(path) for path in locales}
    english = keys_by_locale.get(ENGLISH, set())
    if not english:
        errors.append(f"No English dictionary locales/{ENGLISH}/dictionary.UTF-8.properties")

    # Keys used by the script and the template
    for file_name, keys in used_keys().items():
        for key in sorted(keys - english):
            errors.append(f"{file_name}: key {key} missing in the {ENGLISH} dictionary")

    # Same keys in all languages
    for locale, keys in keys_by_locale.items():
        for key in sorted(english - keys):
            errors.append(f"{locale}: key {key} missing")
        for key in sorted(keys - english):
            errors.append(f"{locale}: key {key} not in the {ENGLISH} dictionary")

    for error in errors:
        print(error)
    print(f"Dictionary: {len(english)} keys, {len(keys_by_locale)} languages, {len(errors)} errors")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
