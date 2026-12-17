"""Tests of the module on the docker stack, with the test data: see tests/README.md.

The stack must be running, with the module installed, the test data imported (make import-test-data)
and the rights set (make import-lizmap-acl).
"""

import json
import os
import re
import subprocess

import pytest
import requests

# URL of Lizmap, see LIZMAP_PORT in the Makefile
BASE_URL = os.getenv("LIZMAP_URL", "http://127.0.0.1:9115")

# Repository of the projects created by make import-test-data
REPOSITORY = "tests"


def login(session: requests.Session, user: str):
    """Authenticate in Lizmap, the password of the test users is their login.

    :param session: The HTTP session
    :param user: The login of the user
    """
    form = session.get(f"{BASE_URL}/admin.php/auth/login")
    form.raise_for_status()
    token = re.search(r'name="__JFORMS_TOKEN__" value="([^"]+)"', form.text)
    assert token, "No token in the login form"
    response = session.post(
        f"{BASE_URL}/admin.php/auth/login/in",
        data={"__JFORMS_TOKEN__": token.group(1), "auth_login": user, "auth_password": user},
    )
    response.raise_for_status()
    # The logout link is only displayed to an authenticated user
    assert "auth/login/out" in session.get(f"{BASE_URL}/index.php").text, f"Login failed for {user}"


@pytest.fixture(scope="session")
def anonymous() -> requests.Session:
    """Session without authentication, without the right to use the tools.

    :return: The HTTP session
    """
    return requests.Session()


@pytest.fixture(scope="session")
def viewer() -> requests.Session:
    """The user viewer, in the group users, without the right to use the tools.

    :return: The HTTP session
    """
    session = requests.Session()
    login(session, "viewer")
    return session


@pytest.fixture(scope="session")
def roaduser() -> requests.Session:
    """The user roaduser, in the group roadnetwork_lizmap, with the right to use the tools.

    :return: The HTTP session
    """
    session = requests.Session()
    login(session, "roaduser")
    return session


@pytest.fixture(scope="session")
def admin() -> requests.Session:
    """The user admin, added to the group roadnetwork_lizmap by the installer of the module.

    :return: The HTTP session
    """
    session = requests.Session()
    login(session, "admin")
    return session


def map_page(session: requests.Session, project: str) -> str:
    """Get the HTML of the map page of a test project.

    :param session: The HTTP session
    :param project: The name of the project
    :return: The HTML of the page
    """
    response = session.get(
        f"{BASE_URL}/index.php/view/map",
        params={"repository": REPOSITORY, "project": project},
        allow_redirects=False,
    )
    # Lizmap redirects to the home page when the map cannot be displayed
    assert response.status_code == 200, response.headers.get("Location")
    return response.text


def module_config(html: str) -> dict | None:
    """Get the configuration given by the module to the script, see roadnetwork.listener.php.

    :param html: The HTML of the map page
    :return: The configuration, None if the page does not have it
    """
    match = re.search(r"var roadNetworkConfig = (\{.*?\});\s*[<\n]", html)
    return json.loads(match.group(1)) if match else None


def module_files(html: str) -> list[str]:
    """Get the URLs of the JavaScript and CSS files of the module in the map page.

    Lizmap 3.10 also adds a preload link for each file: the URLs are returned once.

    :param html: The HTML of the map page
    :return: The URLs, relative to the Lizmap URL, sorted
    """
    pattern = r'"([^"]*/roadnetwork/road_network\.(?:js|css)[^"]*)"'
    return sorted({url.replace("&amp;", "&") for url in re.findall(pattern, html)})


def has_dock(html: str) -> bool:
    """Check if the map page has the mini-dock of the module, see roadnetworkDockable.listener.php.

    :param html: The HTML of the map page
    :return: True if the menu button and the form of the mini-dock are in the page
    """
    return 'id="button-road_network"' in html and 'id="road_network_form"' in html


def run_sql(sql: str) -> str:
    """Run a SQL query in the PostgreSQL database of the docker stack, as the role lizmap.

    :param sql: The SQL query
    :return: The result, without header nor alignment
    """
    command = ["docker", "compose", "exec", "-T", "pgsql", "psql", "-U", "lizmap", "-d", "lizmap"]
    result = subprocess.run(
        [*command, "-v", "ON_ERROR_STOP=1", "-Atc", sql], check=True, capture_output=True, text=True
    )
    return result.stdout.strip()
