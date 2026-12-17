"""Web service of the module: queries about the references, split and merge of the lines, and rights."""

from collections.abc import Iterator

import pytest
import requests

from conftest import BASE_URL, REPOSITORY, map_page, module_config, run_sql

PROJECT = "road_network_tests"
# Safety barrier of the demo data used to split and merge: D102, from marker 1 + 80 m to marker 6 + 150 m
BARRIER_ID = 3
BARRIER_SQL = f"""
    SELECT start_marker_code, start_abscissa, end_marker_code, end_abscissa, round(ST_Length(geom)::numeric)
    FROM road_graph.demo_safety_barriers WHERE id = {BARRIER_ID}
"""


def call(session: requests.Session, method: str, project: str = PROJECT, http: str = "POST", **parameters):
    """Call a method of the web service.

    :param session: The HTTP session
    :param method: The method of the controller service
    :param project: The name of the project
    :param http: The HTTP method
    :param parameters: The parameters of the method
    :return: The HTTP response
    """
    return session.request(
        http,
        f"{BASE_URL}/index.php/roadnetwork/service/{method}",
        params={"repository": REPOSITORY, "project": project},
        json=parameters,
    )


def feature(response: requests.Response) -> dict:
    """Get the only feature of a response.

    :param response: The HTTP response
    :return: The GeoJSON feature
    """
    assert response.status_code == 200, response.text
    features = response.json()["features"]
    assert len(features) == 1
    return features[0]


def wkt(point: dict) -> str:
    """Get the WKT of a GeoJSON point feature.

    :param point: The feature
    :return: The WKT
    """
    longitude, latitude = point["geometry"]["coordinates"]
    return f"POINT({longitude} {latitude})"


def layer_id(session: requests.Session, name: str, project: str = PROJECT) -> str:
    """Get the QGIS id of a layer from the Lizmap configuration of the project.

    :param session: The HTTP session
    :param name: The name of the layer
    :param project: The name of the project
    :return: The id
    """
    config = session.get(
        f"{BASE_URL}/index.php/lizmap/service/getProjectConfig",
        params={"repository": REPOSITORY, "project": project},
    )
    return config.json()["layers"][name]["id"]


def test_point_and_references(roaduser: requests.Session):
    """The point of given references has the same references"""
    references = {"road_code": "D100", "marker_code": 1, "abscissa": 100, "offset": 2.5, "side": "right"}
    point = feature(call(roaduser, "point", **references))
    assert point["geometry"]["type"] == "Point"
    for road_code in ("", "D100"):
        properties = feature(call(roaduser, "references", wkt=wkt(point), road_code=road_code))["properties"]
        assert properties["road_code"] == "D100"
        assert properties["marker_code"] == 1
        assert properties["abscissa"] == pytest.approx(100, abs=0.2)
        assert properties["offset"] == pytest.approx(2.5, abs=0.1)
        assert properties["side"] == "right"


def test_nothing_found(roaduser: requests.Session):
    """No error when there is no road at the point, or when the road does not exist"""
    assert feature(call(roaduser, "references", wkt="POINT(0 0)"))["properties"]["road_code"] is None
    unknown = {"road_code": "UNKNOWN ' \" --", "marker_code": 1, "abscissa": 0}
    assert feature(call(roaduser, "point", **unknown))["geometry"] is None
    assert call(roaduser, "tip", tip="start", type="edge", **unknown).json()["features"] == []


def test_line(roaduser: requests.Session):
    """Line between two references"""
    line = feature(
        call(
            roaduser,
            "line",
            road_code="D100",
            start_marker_code=1,
            start_abscissa=120,
            end_marker_code=2,
            end_abscissa=180,
        )
    )
    assert line["geometry"]["type"] == "MultiLineString"
    properties = line["properties"]
    assert (properties["start_marker_code"], properties["start_abscissa"]) == (1, 120)
    assert (properties["end_marker_code"], properties["end_abscissa"]) == (2, 180)


def test_tip(roaduser: requests.Session):
    """Start and end of the edge and of the road"""
    references = {"road_code": "D100", "marker_code": 2, "abscissa": 30}
    tips = {}
    for tip in ("start", "end"):
        for type_ in ("edge", "road"):
            properties = feature(call(roaduser, "tip", tip=tip, type=type_, **references))["properties"]
            tips[(tip, type_)] = (properties["marker_code"], properties["abscissa"])
    assert tips[("start", "road")] == (0, 0)
    assert tips[("start", "road")] <= tips[("start", "edge")] <= (2, 30)
    assert (2, 30) <= tips[("end", "edge")] <= tips[("end", "road")]


@pytest.mark.parametrize(
    ("method", "parameters"),
    [
        ("references", {}),
        ("references", {"wkt": "LINESTRING(0 0, 1 1)"}),
        ("references", {"wkt": "POINT(1000 0)"}),
        ("references", {"wkt": ["POINT(0 0)"]}),
        ("point", {"road_code": "D100", "marker_code": 1}),
        ("point", {"road_code": "D100", "marker_code": "a", "abscissa": 0}),
        ("point", {"road_code": "D100", "marker_code": 1, "abscissa": 0, "side": "top"}),
        ("tip", {"road_code": "D100", "marker_code": 1, "abscissa": 0, "tip": "start", "type": "node"}),
    ],
)
def test_invalid_parameters(roaduser: requests.Session, method: str, parameters: dict):
    """A missing or invalid parameter is an error 400 with a message"""
    response = call(roaduser, method, **parameters)
    assert response.status_code == 400
    assert "parameter" in response.json()["error"]


@pytest.mark.parametrize("user", ["anonymous", "viewer"])
@pytest.mark.parametrize("method", ["references", "point", "line", "tip", "split", "merge"])
def test_right_needed(request: pytest.FixtureRequest, user: str, method: str):
    """The web service needs the right roadnetwork.use"""
    assert call(request.getfixturevalue(user), method).status_code == 403


@pytest.mark.parametrize("project", ["unknown", "road_network_no_module", "road_network_wrong_layer"])
def test_project_without_module(roaduser: requests.Session, project: str):
    """Error 404 for a project which does not exist, or does not use the module"""
    assert call(roaduser, "references", project=project, wkt="POINT(0 0)").status_code == 404


def test_split_and_merge(roaduser: requests.Session):
    """A line is split in two, then merged again with the new line"""
    barriers = module_config(map_page(roaduser, PROJECT))["lineLayerIds"][0]
    before = run_sql(BARRIER_SQL)

    # Split on the line, at marker 3 + 50 m, with its offset and side
    point = feature(
        call(roaduser, "point", road_code="D102", marker_code=3, abscissa=50, offset=3, side="right")
    )
    split = call(roaduser, "split", layer_id=barriers, feature_id=BARRIER_ID, wkt=wkt(point))
    assert split.status_code == 200, split.text
    assert split.json()["status"] == "success", split.text
    new_id = int(run_sql("SELECT max(id) FROM road_graph.demo_safety_barriers"))
    assert new_id > BARRIER_ID
    assert run_sql(BARRIER_SQL) != before

    # Merge: the first line is kept, with its initial references
    merge = call(roaduser, "merge", layer_id=barriers, feature_id_a=BARRIER_ID, feature_id_b=new_id)
    assert merge.status_code == 200, merge.text
    assert merge.json()["status"] == "success", merge.text
    assert run_sql(f"SELECT count(*) FROM road_graph.demo_safety_barriers WHERE id = {new_id}") == "0"
    assert run_sql(BARRIER_SQL) == before


def test_split_error_of_the_database(roaduser: requests.Session):
    """The message of the database is returned when the line cannot be split, here far from the point"""
    barriers = module_config(map_page(roaduser, PROJECT))["lineLayerIds"][0]
    response = call(roaduser, "split", layer_id=barriers, feature_id=BARRIER_ID, wkt="POINT(0 45)")
    assert response.status_code == 200
    assert response.json()["status"] == "error"
    assert "not close enough" in response.json()["message"]


def test_changes_only_with_post(roaduser: requests.Session):
    """The methods changing the data refuse the other HTTP methods"""
    for method in ("split", "merge"):
        assert call(roaduser, method, http="GET").status_code == 405


@pytest.mark.parametrize(
    ("project", "name"),
    [
        # Points of the managed objects, and layer of the graph which is not editable in Lizmap
        (PROJECT, "demo_trees"),
        (PROJECT, "edges"),
        # Lines whose geometry cannot be modified
        ("road_network_read_only", "demo_safety_barriers"),
    ],
)
def test_changes_forbidden(roaduser: requests.Session, project: str, name: str):
    """Only the lines of the managed objects that the user can edit are split and merged"""
    layer = layer_id(roaduser, name, project)
    split = call(roaduser, "split", project=project, layer_id=layer, feature_id=1, wkt="POINT(0 45)")
    assert split.status_code == 403
    merge = call(roaduser, "merge", project=project, layer_id=layer, feature_id_a=1, feature_id_b=2)
    assert merge.status_code == 403


@pytest.fixture
def own_barrier() -> Iterator[int]:
    """Safety barrier belonging to roaduser in the project road_network_filtered, for the time of a test.

    The other barriers belong to nobody: they are excluded by the filter of the layer.

    :return: The id of the barrier
    """
    table = "road_graph.demo_safety_barriers"
    material = run_sql(f"SELECT material FROM {table} WHERE id = {BARRIER_ID}")
    run_sql(f"UPDATE {table} SET material = 'roaduser' WHERE id = {BARRIER_ID}")
    yield BARRIER_ID
    run_sql(f"UPDATE {table} SET material = '{material}' WHERE id = {BARRIER_ID}")


def test_changes_filtered_by_user(roaduser: requests.Session, admin: requests.Session, own_barrier: int):
    """The lines excluded by the filter of the layer for the user are not split nor merged"""
    project = "road_network_filtered"
    all_lines = "SELECT md5(string_agg(b::text, ',' ORDER BY id)) FROM road_graph.demo_safety_barriers AS b"
    barriers = layer_id(roaduser, "demo_safety_barriers", project)
    before = run_sql(all_lines)
    point = feature(
        call(roaduser, "point", road_code="D102", marker_code=3, abscissa=50, offset=3, side="right")
    )
    other_point = feature(
        call(roaduser, "point", road_code="D100", marker_code=1, abscissa=300, offset=2, side="right")
    )

    # Line of nobody, then merge with it, as the first or the second line
    other = 1
    parameters = {"project": project, "layer_id": barriers}
    split = call(roaduser, "split", feature_id=other, wkt=wkt(other_point), **parameters)
    assert split.status_code == 403, split.text
    for id_a, id_b in ((other, own_barrier), (own_barrier, other)):
        merge = call(roaduser, "merge", feature_id_a=id_a, feature_id_b=id_b, **parameters)
        assert merge.status_code == 403, merge.text

    # Line of roaduser, for another user
    split = call(admin, "split", feature_id=own_barrier, wkt=wkt(point), **parameters)
    assert split.status_code == 403, split.text
    assert run_sql(all_lines) == before

    # Own line: the new line has the same owner, they can be merged again
    split = call(roaduser, "split", feature_id=own_barrier, wkt=wkt(point), **parameters)
    assert split.status_code == 200 and split.json()["status"] == "success", split.text
    new_id = int(run_sql("SELECT max(id) FROM road_graph.demo_safety_barriers"))
    assert new_id > own_barrier
    merge = call(roaduser, "merge", feature_id_a=own_barrier, feature_id_b=new_id, **parameters)
    assert merge.status_code == 200 and merge.json()["status"] == "success", merge.text
