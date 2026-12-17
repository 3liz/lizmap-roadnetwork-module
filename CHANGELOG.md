# Changelog

## Unreleased

## 0.2.0 - 2026-12-17

### Summary

**Upgrade notes**

* Launch the installer of Lizmap Web Client and empty its cache, see *Upgrade the module* in the README
* The road network actions can be removed from the actions files `.qgs.action` of the projects
* The function `lizmap_get_data` can be removed from the database, if no other action uses it

### Changed

* **Web service**: the module runs its own queries, the Lizmap actions file and the function `lizmap_get_data`
  are no longer needed
* **Split and merge**: available for the editable line layers listed in the table `road_graph.managed_objects`,
  with the editing rights and filters of the user also checked by the server

### Fixed

* **Hover tool**: available again when the editing form of an existing object is closed
* **Editing form**: message displayed when the geometry is created with the button Create
* **Editing form**: values typed by the user no longer replaced by the late result of a previous request
* **Merge**: the buttons can be used again after a merge canceled in the confirmation

## 0.1.1 - 2026-12-04

### Changed

* **Editing**: the road chosen in the references form is copied in the field `road_code` of the editing form,
  saved if this field is editable or hidden

## 0.1.0 - 2026-12-02

### Added

* **Module**: first version, with the linters of the JavaScript, CSS and PHP code
* **Project variables**: the tools are loaded for the projects with the variable `road_network_edges_layer_id`
  and configured with the other `road_network_*` variables
* **Rights**: the tools are loaded only for the users with the right `Use the road network tools in the map`,
  given to the group `Road network Lizmap` created at the installation
* **Mini-dock**: form of the references, with the road icon in the menu of the map
* **Script**: tools of the plugin road network, configured by the project variables,
  in the language of the user (English and French)
* **Lizmap actions**: the tools are not loaded if the actions of the edges layer or the functions
  `lizmap_get_data` and `query_to_geojson` are missing, with a message in the Lizmap admin log
* **Editing**: references of the edited object read from its geometry when the form is opened,
  and road code, offset and side from the middle of a line when the form has no such fields
