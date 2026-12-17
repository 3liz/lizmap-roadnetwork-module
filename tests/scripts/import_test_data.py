"""Create the database structure and the test data of the QGIS plugin road network, and the Lizmap projects.

Run in the qgis-tools service with `make import-test-data`: the plugin repository is mounted in /srv/plugin,
the SQL files of the tests in /srv/sql.

* The structure is created by the algorithm of the plugin, in EPSG:2154, replacing the existing one.
* The test data are those of the tests of the plugin, with demo managed objects (trees, safety barriers).
* The projects are created from the administration project of the plugin, with the demo layers,
  and different project variables of the module, see PROJECTS.
"""

import json
import sys

from pathlib import Path

from qgis.core import (
    QgsApplication,
    QgsCoordinateReferenceSystem,
    QgsProject,
    QgsProviderRegistry,
    QgsEditorWidgetSetup,
    QgsVectorLayer,
)

# Name of the QGIS connection, and of the PostgreSQL service used by the Lizmap projects
CONNECTION = "roadnetwork"
CRS = "EPSG:2154"
# Repository of the plugin, and the files used from it
PLUGIN = Path("/srv/plugin")
SQL_FILES = (
    PLUGIN / "tests" / "data" / "sql" / "test_data.sql",
    Path("/srv/sql/demo_objects.sql"),
)
# Directory of the Lizmap repository tests
REPOSITORY = Path("/srv/projects/tests")
# Id of the edges layer in the administration project of the plugin
EDGES_LAYER_ID = "edges_7df8a321_25e8_4a67_9bf8_796e4782e147"
# Project variables of the module
MODULE_VARIABLES = (
    "road_network_edges_layer_id",
    "road_network_roads_layer_name",
    "road_network_roads_order_field",
    "road_network_min_scale",
    "road_network_zoom_scale",
    "road_network_split_rights",
    "road_network_merge_rights",
)
# Projects created, with their project variables of the module
PROJECTS = {
    # All the variables, with valid values
    "road_network_tests": {
        "road_network_edges_layer_id": EDGES_LAYER_ID,
        "road_network_roads_layer_name": "roads",
        "road_network_roads_order_field": "road_order",
        "road_network_min_scale": "100000",
        "road_network_zoom_scale": "5000",
        "road_network_split_rights": "createFeature, modifyGeometry",
        "road_network_merge_rights": "createFeature,modifyGeometry,deleteFeature",
    },
    # Invalid optional values: the default values are used
    "road_network_invalid": {
        "road_network_edges_layer_id": EDGES_LAYER_ID,
        "road_network_roads_layer_name": "unknown_layer",
        "road_network_roads_order_field": "road order",
        "road_network_min_scale": "-10",
        "road_network_zoom_scale": "abc",
        "road_network_split_rights": "createFeature,unknownRight",
        "road_network_merge_rights": "",
    },
    # Edges layer which does not exist: the module is not used
    "road_network_wrong_layer": {
        "road_network_edges_layer_id": "edges_which_does_not_exist",
    },
    # No variable: the module is not used
    "road_network_no_module": {},
    # The safety barriers cannot be modified, see READ_ONLY_PROJECTS
    "road_network_read_only": {"road_network_edges_layer_id": EDGES_LAYER_ID},
    # Each user can only see and edit their own safety barriers, see LOGIN_FILTERED_PROJECTS
    "road_network_filtered": {"road_network_edges_layer_id": EDGES_LAYER_ID},
}
# Titles of the projects, displayed in the home page of Lizmap, and their abstracts
PROJECT_TITLES = {
    "road_network_tests": ("Road network", "All the project variables of the module, with valid values"),
    "road_network_invalid": (
        "Road network - invalid variables",
        "Invalid values of the optional variables, replaced by the default values",
    ),
    "road_network_wrong_layer": (
        "Road network - wrong edges layer",
        "The edges layer does not exist: no tools",
    ),
    "road_network_no_module": ("Road network - no variable", "No project variable of the module: no tools"),
    "road_network_read_only": (
        "Road network - read-only lines",
        "The geometry of the safety barriers cannot be modified: no split nor merge",
    ),
    "road_network_filtered": (
        "Road network - lines filtered by user",
        "Only the safety barriers of the authenticated user can be displayed, split and merged",
    ),
}
# Projects without the editing capability modifyGeometry on the line demo layers
READ_ONLY_PROJECTS = ("road_network_read_only",)
# Projects whose line demo layers are filtered by user. The login is compared to the field material:
# it avoids adding to the demo layers a field only used by these tests
LOGIN_FILTERED_PROJECTS = ("road_network_filtered",)
LOGIN_FILTER_FIELD = "material"
# Demo layers of managed objects, with references, offset and side, which can be edited in Lizmap:
# name => QGIS geometry type of the data source, Lizmap geometry type
DEMO_LAYERS = {
    "demo_trees": ("Point", "point"),
    "demo_safety_barriers": ("MultiLineString", "line"),
}
# Field road_code of the demo layers in the editing form: hidden (widget Hidden of QGIS), or read-only,
# to test the copy of the road chosen in the references form of the module
DEMO_ROAD_CODE_FIELDS = {
    "demo_trees": "hidden",
    "demo_safety_barriers": "readonly",
}
# Demo layers with an attribute table in Lizmap
DEMO_ATTRIBUTE_TABLES = ("demo_safety_barriers",)
DEMO_GROUP = "Demo"
# Group of the layers of the editing sessions, not used in Lizmap: the editing is done with the QGIS plugin
EDITING_GROUP = "Editing"
# Layers displayed at the start of the map, with their parent groups
VISIBLE_LAYERS = ("markers", "edges")
# Metadata of the Lizmap configuration accepted by all the versions of Lizmap Web Client supported
# by the module: those of the administration project are refused by Lizmap Web Client 3.8 and above
LIZMAP_METADATA = {
    "lizmap_plugin_version_str": "4.5.0",
    "lizmap_plugin_version": 40500,
    "lizmap_web_client_target_version": 30900,
}


def create_database():
    """Create the database structure with the plugin, then import the test data."""
    # Imported here, the plugin needs a QgsApplication
    import processing

    from processing.core.Processing import Processing

    from roadnetwork.processing.provider import Provider

    # Connection used by the algorithms of the plugin
    metadata = QgsProviderRegistry.instance().providerMetadata("postgres")
    metadata.saveConnection(metadata.createConnection(f"service='{CONNECTION}'", {}), CONNECTION)
    connection = metadata.findConnection(CONNECTION)

    # Structure of the database, replacing the existing one
    Processing.initialize()
    provider = Provider()
    QgsApplication.processingRegistry().addProvider(provider)
    result = processing.run(
        f"{provider.id()}:create_database_structure",
        {"CONNECTION_NAME": CONNECTION, "CRS": CRS, "OVERRIDE": True},
    )
    if result.get("OUTPUT_STATUS") != 1:
        sys.exit(f"The creation of the database structure failed: {result}")
    print(f"Database structure created, version {result.get('OUTPUT_VERSION')}")

    # Empty tables, like the tests of the plugin do before importing the test data: the structure
    # already contains some data, for example the glossary of the road classes
    tables = (
        "roads", "nodes", "edges", "markers", "editing_sessions", "managed_objects", "glossary_road_class",
    )
    connection.executeSql(
        "\n".join(
            f"TRUNCATE {schema}.{table} RESTART IDENTITY CASCADE;"
            for schema in ("road_graph", "road_graph_editing")
            for table in tables
        )
    )

    # Test data
    for sql_file in SQL_FILES:
        connection.executeSql(sql_file.read_text(encoding="utf-8"))
        print(f"SQL file {sql_file.name} imported")


def remove_editing_layers(project: QgsProject, config: dict):
    """Remove the group of the layers of the editing sessions from the project and the Lizmap configuration.

    :param project: The project, read from the model
    :param config: The Lizmap configuration of the project, changed in place
    """
    root = project.layerTreeRoot()
    group = root.findGroup(EDITING_GROUP)
    if group is None:
        return
    # Layers and groups of the group, removed from the configuration
    layer_ids = group.findLayerIds()
    group_names = {EDITING_GROUP, *(child.name() for child in group.findGroups(True))}
    config["layers"] = {
        name: layer
        for name, layer in config["layers"].items()
        if layer.get("id") not in layer_ids and not (layer.get("type") == "group" and name in group_names)
    }
    root.removeChildNode(group)
    project.removeMapLayers(layer_ids)


def show_layers(project: QgsProject, config: dict):
    """Display the layers of VISIBLE_LAYERS at the start of the map, with their parent groups.

    :param project: The project, read from the model
    :param config: The Lizmap configuration of the project, changed in place
    """
    root = project.layerTreeRoot()
    for name in VISIBLE_LAYERS:
        node = root.findLayer(project.mapLayersByName(name)[0].id())
        node.setItemVisibilityCheckedParentRecursive(True)
        config["layers"][name]["toggled"] = "True"
        # Parent groups, in the Lizmap configuration
        parent = node.parent()
        while parent is not None and parent != root:
            if parent.name() in config["layers"]:
                config["layers"][parent.name()]["toggled"] = "True"
            parent = parent.parent()


def set_road_code_field(layer: QgsVectorLayer, mode: str):
    """Configure the field road_code of a demo layer in the editing form.

    :param layer: The demo layer
    :param mode: hidden for the widget Hidden, readonly for a field not editable
    """
    index = layer.fields().indexOf("road_code")
    if mode == "hidden":
        layer.setEditorWidgetSetup(index, QgsEditorWidgetSetup("Hidden", {}))
    elif mode == "readonly":
        config = layer.editFormConfig()
        config.setReadOnly(index, True)
        layer.setEditFormConfig(config)


def add_demo_layers(project: QgsProject, config: dict, templates: dict):
    """Add the demo layers to the project, in a group, and to the Lizmap configuration, editable.

    :param project: The project, read from the model
    :param config: The Lizmap configuration of the project, changed in place
    :param templates: The Lizmap configuration of a layer and of a group of the model, by type
    """
    group = project.layerTreeRoot().insertGroup(0, DEMO_GROUP)
    config["editionLayers"] = {}
    config["attributeLayers"] = {}
    for order, (name, (qgis_type, lizmap_type)) in enumerate(DEMO_LAYERS.items()):
        # Layer of the table of the demo objects
        uri = (
            f"service='{CONNECTION}' key='id' estimatedmetadata=true srid=2154 type={qgis_type} "
            f'checkPrimaryKeyUnicity=\'1\' table="road_graph"."{name}" (geom)'
        )
        layer = QgsVectorLayer(uri, name, "postgres")
        if not layer.isValid():
            sys.exit(f"The demo layer {name} is not valid: {uri}")
        project.addMapLayer(layer, False)
        group.addLayer(layer)
        set_road_code_field(layer, DEMO_ROAD_CODE_FIELDS[name])

        # Published in WFS: the editing of Lizmap reads the feature with WFS
        wfs_layers, _ = project.readListEntry("WFSLayers", "/")
        project.writeEntry("WFSLayers", "/", [*wfs_layers, layer.id()])
        project.writeEntry("WFSLayersPrecision", "/" + layer.id(), 8)
        extent = layer.extent()

        # Lizmap configuration of the layer, from the one of the model, with the popup, and its editing:
        # Lizmap Web Client refuses a configuration without all the properties of the layers
        layer_config = json.loads(json.dumps(templates["layer"]))
        layer_config.update(
            {
                "id": layer.id(),
                "name": name,
                "title": name,
                "geometryType": lizmap_type,
                "extent": [extent.xMinimum(), extent.yMinimum(), extent.xMaximum(), extent.yMaximum()],
                "crs": CRS,
                "toggled": "True",
                "popup": "True",
            }
        )
        config["layers"][name] = layer_config
        config["editionLayers"][name] = {
            "layerId": layer.id(),
            "provider": "postgres",
            "geometryType": lizmap_type,
            "capabilities": {
                "createFeature": "True",
                "allow_without_geom": "False",
                "modifyAttribute": "True",
                "modifyGeometry": "True",
                "deleteFeature": "True",
            },
            "snap_vertices": "False",
            "snap_segments": "False",
            "snap_intersections": "False",
            "order": order,
        }

        # Attribute table of some demo layers only: in Lizmap Web Client 3.9, the attribute table tool stops
        # the event lizmapeditionfeaturemodified for the layers without attribute table
        if name in DEMO_ATTRIBUTE_TABLES:
            config["attributeLayers"][name] = {
                "layerId": layer.id(),
                "primaryKey": "id",
                "hiddenFields": "",
                "pivot": "False",
                "hideAsChild": "False",
                "hideLayer": "False",
                "custom_config": "False",
                "order": order,
            }
    group_config = json.loads(json.dumps(templates["group"]))
    group_config.update({"id": DEMO_GROUP, "name": DEMO_GROUP, "title": DEMO_GROUP, "toggled": "True"})
    config["layers"][DEMO_GROUP] = group_config


def create_projects():
    """Create the Lizmap projects of PROJECTS from the administration project of the plugin."""
    from roadnetwork.processing.tools import createAdministrationProjectFromTemplate

    # Model: the administration project, with the data sources of the connection and the extent of the data
    REPOSITORY.mkdir(parents=True, exist_ok=True)
    model = REPOSITORY / "road_network_model.qgs"
    if not createAdministrationProjectFromTemplate(CONNECTION, QgsCoordinateReferenceSystem(CRS), str(model)):
        sys.exit("The creation of the administration project failed")
    model_config = json.loads(Path(f"{model}.cfg").read_text(encoding="utf-8"))

    # Configuration of a layer and of a group of the model, used as template for the demo layers and group
    templates = {"layer": model_config["layers"]["markers"], "group": model_config["layers"]["Data"]}
    model_config["metadata"].update(LIZMAP_METADATA)

    project = QgsProject.instance()
    for name, variables in PROJECTS.items():
        path = REPOSITORY / f"{name}.qgs"

        # Project with the layers of the model, which must be valid
        if not project.read(str(model)):
            sys.exit(f"Unable to read the project {model}")
        for layer in project.mapLayers().values():
            if layer.providerType() == "postgres" and not layer.isValid():
                sys.exit(f"The layer {layer.name()} is not valid: {layer.source()}")

        # Layers of the map, and their Lizmap configuration: no editing layers, displayed layers, demo layers
        config = json.loads(json.dumps(model_config))
        remove_editing_layers(project, config)
        show_layers(project, config)
        add_demo_layers(project, config, templates)
        if name in READ_ONLY_PROJECTS:
            for layer_config in config["editionLayers"].values():
                if layer_config["geometryType"] == "line":
                    layer_config["capabilities"]["modifyGeometry"] = "False"
        if name in LOGIN_FILTERED_PROJECTS:
            config["loginFilteredLayers"] = {
                layer_name: {
                    "layerId": layer_config["layerId"],
                    "filterAttribute": LOGIN_FILTER_FIELD,
                    "filterPrivate": "True",
                    "edition_only": "False",
                    "order": layer_config["order"],
                }
                for layer_name, layer_config in config["editionLayers"].items()
                if layer_config["geometryType"] == "line"
            }

        # Title and abstract, displayed in the home page of Lizmap
        title, abstract = PROJECT_TITLES[name]
        project.setTitle(title)
        project.writeEntry("WMSServiceTitle", "/", title)
        project.writeEntry("WMSServiceAbstract", "/", abstract)

        # Variables of the module, keeping the other variables of the model: the variables of the module
        # set in the model, like the edges layer of the administration project, are replaced
        custom = {
            key: value for key, value in project.customVariables().items() if key not in MODULE_VARIABLES
        }
        custom.update(variables)
        project.setCustomVariables(custom)
        if not project.write(str(path)):
            sys.exit(f"Unable to write the project {path}")
        Path(f"{path}.cfg").write_text(json.dumps(config, indent=4, ensure_ascii=False), encoding="utf-8")

        # Actions file of a previous version of the tests: the module does not use the Lizmap actions
        Path(f"{path}.action").unlink(missing_ok=True)
        print(f"Lizmap project {path} created")

    # Remove the projects which are no longer in PROJECTS, and the model
    for path in REPOSITORY.glob("road_network_*.qgs"):
        if path.stem not in PROJECTS and path != model:
            for file in (path, Path(f"{path}.cfg"), Path(f"{path}.action")):
                file.unlink(missing_ok=True)
    project.clear()
    model.unlink()
    Path(f"{model}.cfg").unlink()


if __name__ == "__main__":
    app = QgsApplication([], False)
    app.initQgis()
    create_database()
    create_projects()
    app.exitQgis()
