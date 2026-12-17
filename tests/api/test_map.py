"""Map page of the test projects: configuration, files and mini-dock added by the listeners of the module."""

import pytest
import requests

from conftest import BASE_URL, has_dock, map_page, module_config, module_files, run_sql

# Default values of the optional settings, see roadnetworkConfig::OPTIONAL_SETTINGS
DEFAULTS = {
    "roadsLayerName": "roads",
    "orderField": "road_order",
    "minScale": 50000,
    "zoomScale": 2500,
    "splitRights": ["createFeature", "modifyGeometry"],
    "mergeRights": ["createFeature", "modifyGeometry"],
}
EDGES_LAYER_ID = "edges_7df8a321_25e8_4a67_9bf8_796e4782e147"


@pytest.mark.parametrize("user", ["anonymous", "viewer"])
def test_no_tools_without_right(request: pytest.FixtureRequest, user: str):
    """A user without the right roadnetwork.use has no configuration, no files and no mini-dock"""
    html = map_page(request.getfixturevalue(user), "road_network_tests")
    assert module_config(html) is None
    assert module_files(html) == []
    assert not has_dock(html)


@pytest.mark.parametrize("user", ["roaduser", "admin"])
def test_tools_with_right(request: pytest.FixtureRequest, user: str):
    """A user with the right, given by the group roadnetwork_lizmap, has the tools"""
    html = map_page(request.getfixturevalue(user), "road_network_tests")
    assert module_config(html) is not None
    assert has_dock(html)


def test_config_from_project_variables(roaduser: requests.Session):
    """The configuration comes from the valid project variables of the module"""
    config = module_config(map_page(roaduser, "road_network_tests"))
    assert config["edgesLayerId"] == EDGES_LAYER_ID
    assert config["roadsLayerName"] == "roads"
    assert config["orderField"] == "road_order"
    assert config["minScale"] == 100000
    assert config["zoomScale"] == 5000
    # Spaces around the commas are removed
    assert config["splitRights"] == ["createFeature", "modifyGeometry"]
    assert config["mergeRights"] == ["createFeature", "modifyGeometry", "deleteFeature"]


def test_invalid_values_replaced_by_defaults(roaduser: requests.Session):
    """The invalid values of the optional variables are replaced by the default values"""
    config = module_config(map_page(roaduser, "road_network_invalid"))
    assert config["edgesLayerId"] == EDGES_LAYER_ID
    for key, value in DEFAULTS.items():
        assert config[key] == value, key


@pytest.mark.parametrize(
    "project",
    [
        "road_network_no_module",
        "road_network_wrong_layer",
    ],
)
def test_project_without_module(roaduser: requests.Session, project: str):
    """Nothing is added for a project without the variable of the edges layer, or with a missing layer"""
    html = map_page(roaduser, project)
    assert module_config(html) is None
    assert module_files(html) == []
    assert not has_dock(html)


def test_files_of_the_module(roaduser: requests.Session):
    """The JavaScript and CSS files of the module are given by Lizmap"""
    urls = module_files(map_page(roaduser, "road_network_tests"))
    assert len(urls) == 2
    for url in urls:
        response = roaduser.get(f"{BASE_URL}{url}")
        assert response.status_code == 200, url
        assert "lizRoadNetwork" in response.text or "road_network" in response.text


def test_dictionary(roaduser: requests.Session):
    """The texts of the script, by key"""
    config = module_config(map_page(roaduser, "road_network_tests"))
    assert config["dict"]["dock.title"] == "Road network"
    assert config["dict"]["form.road"] == "Road"
    # Placeholders kept for the script
    assert "{scale}" in config["dict"]["info.zoom.in"]
    assert "{detail}" in config["dict"]["action.split.error"]


def test_line_layers(roaduser: requests.Session):
    """Only the editable line layers of the managed objects can be split and merged: not the trees nor the edges"""
    config = module_config(map_page(roaduser, "road_network_tests"))
    assert len(config["lineLayerIds"]) == 1
    assert config["lineLayerIds"][0].startswith("demo_safety_barriers")


@pytest.mark.parametrize(
    "function", ["get_reference_from_point", "get_road_point_from_reference", "get_road_substring_from_references"]
)
def test_no_tools_without_database_function(roaduser: requests.Session, function: str):
    """Nothing is added if a function of the schema road_graph does not exist in the database"""
    run_sql(f"ALTER FUNCTION road_graph.{function} RENAME TO {function}_renamed")
    try:
        html = map_page(roaduser, "road_network_tests")
        assert module_config(html) is None
        assert not has_dock(html)
    finally:
        run_sql(f"ALTER FUNCTION road_graph.{function}_renamed RENAME TO {function}")
    assert module_config(map_page(roaduser, "road_network_tests")) is not None
