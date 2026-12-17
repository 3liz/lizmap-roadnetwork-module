/**
 * @license MPL-2.0
 * This script has been developed by the "community"
 * There isn't any guarantee that this script will work on another version of Lizmap Web Client.
 */

window.lizRoadNetwork = function () {

    // Configuration given by the module roadnetwork of Lizmap Web Client, only for the projects
    // with the variable road_network_edges_layer_id, and for the users with the right to use the tools.
    // The values come from the road_network_* variables of the QGIS project, see the module README.
    const ROAD_CONFIG = window.roadNetworkConfig;
    if (!ROAD_CONFIG) {
        return null;
    }

    // Do not start twice: the script may also be still copied in the media/js folder of the project
    if (window.lizRoadNetwork) {
        console.warn('Road network - the script is loaded twice: remove its copy from the media/js folder');
        return window.lizRoadNetwork;
    }

    // Smallest scale denominator for the click and hover tools: at a smaller scale, the user must zoom in
    const ROAD_MIN_SCALE = ROAD_CONFIG.minScale;
    // WFS name of the roads layer, used to fill the list of roads
    const ROAD_ROADS_LAYER_NAME = ROAD_CONFIG.roadsLayerName;
    // QGIS IDs of the editable line layers of the managed objects, whose lines can be split and merged
    const ROAD_LINE_LAYER_IDS = ROAD_CONFIG.lineLayerIds || [];
    // URLs of the web service of the module, by method: references, point, line, tip, split, merge
    const ROAD_URLS = ROAD_CONFIG.urls;
    // Field of the roads layer used to sort the list of roads
    const ROAD_ORDER_FIELD = ROAD_CONFIG.orderField;
    // Scale used to zoom on the point found from the references of the mini-dock form:
    // the closest scale among the scales of the map is used
    const ROAD_ZOOM_SCALE = ROAD_CONFIG.zoomScale;
    // Editing rights needed by the user on a line layer to see the buttons
    // "Split a line at a point" and "Merge two lines" in the popup of its features:
    // 'createFeature', 'modifyAttribute', 'modifyGeometry', 'deleteFeature'
    const ROAD_SPLIT_NEEDED_RIGHTS = ROAD_CONFIG.splitRights;
    const ROAD_MERGE_NEEDED_RIGHTS = ROAD_CONFIG.mergeRights;

    // Texts in the language of the user, by key
    const ROAD_DICT = ROAD_CONFIG.dict || {};

    // Style of the geometries returned by the web service: the red point and the red line
    const ROAD_RESULT_STYLE = {
        'stroke-color': 'rgb(255,50,50)',
        'stroke-width': 1.25,
        'circle-radius': 5,
        'circle-fill-color': 'rgba(255,50,50,0.4)',
        'circle-stroke-width': 1.25,
        'circle-stroke-color': 'rgb(255,50,50)'
    };
    // OpenLayers layer displaying these geometries, created by init()
    let ROAD_RESULT_LAYER = null;

    const ROAD_MERGE_LINES_STATE = {
        'layer_id': null,
        'feature_id_a': null,
        'feature_id_b': null
    };

    // Keys of the text and title of the merge buttons, by state, see refreshMergeButtons
    const ROAD_MERGE_LINES_BUTTONS = {
        choose: {
            'text': 'merge.choose',
            'title': 'merge.choose.title'
        },
        with: {
            'text': 'merge.with.chosen',
            'title': 'merge.with.chosen.title'
        },
        running: {
            'text': 'merge.running',
            'title': 'merge.running.title'
        },
        chosen: {
            'text': 'merge.chosen',
            'title': 'merge.chosen.title'
        }
    };

    // Hover related variables
    let HOVER_WAIT = false;
    const HOVER_WAIT_MILLISECONDS = 200;

    // State of the references form, above the Lizmap editing form
    // ---
    // Number of changes of the geometry and of the references made by the user: a response of the web service
    // is ignored if another change has been made since its request
    let ROAD_EDITION_CHANGES = 0;
    // True while the script replaces the edited geometry, to ignore the event sent by Lizmap for this change
    let ROAD_EDITION_REPLACING_GEOMETRY = false;
    // References of the geometry of the edited feature, read when the editing form is displayed, null if not read:
    // road code, offset and side (used when the Lizmap editing form has no such fields), marker codes and abscissas
    let ROAD_EDITION_DATA_REFERENCES = null;
    // Value of the field road_code of the Lizmap editing form when the form is displayed, null without such field:
    // restored by the button Reset, since the road chosen in the references form is copied in this field
    let ROAD_EDITION_LIZMAP_ROAD_CODE = null;

    /**
     * Initialize the tool
     * @returns {boolean} True when initialized
     */
    function init() {
        // Add the layer of the results in the map
        ROAD_RESULT_LAYER = new lizMap.ol.layer.Vector({
            source: new lizMap.ol.source.Vector({wrapX: false}),
            style: ROAD_RESULT_STYLE
        });
        ROAD_RESULT_LAYER.setProperties({name: 'RoadNetworkResultLayer'});
        lizMap.mainLizmap.map.addToolLayer(ROAD_RESULT_LAYER);

        // Add interface
        addInterface();

        // Listen to Lizmap events
        lizMap.events.on({
            'minidockopened': function(evt) {
                if (evt.id == 'road_network') activateMapClickTool();
            },

            'minidockclosed': function(evt) {
                if (evt.id == 'road_network') {
                    deactivateMapClickTool();
                    ROAD_RESULT_LAYER.getSource().clear();

                    // Deactivate the hover tool: it must not send requests when the mini-dock is closed,
                    // for example when the print tool is opened
                    const toggleHover = document.getElementById('rd_toggle_hover');
                    if (toggleHover && toggleHover.checked) {
                        toggleHover.checked = false;
                        deactivateHoverTool();
                    }
                }
            },

            'lizmapeditionformdisplayed': function(event) {
                // Add the form used to create the geometry from the references
                addBuildGeometryElements();

                // Deactivate the hover tool when the edition form is displayed
                const toggleHover = document.getElementById('rd_toggle_hover');
                if (toggleHover.checked) {
                    toggleHover.checked = false;
                    deactivateHoverTool();
                }

                // Deactivate the checkbox to avoid activating the hover tool when the edition form is displayed
                toggleHover.setAttribute('disabled', 'disabled');
            },

            // Sent each time the editing form is closed: feature created or modified, or editing canceled.
            // Do not use lizmapeditionfeaturemodified: in Lizmap Web Client 3.9, the attribute table tool stops
            // this event when the edited layer has no attribute table
            'lizmapeditionformclosed': function() {
                // Ignore the responses of the web service received later
                ROAD_EDITION_CHANGES++;

                // Show the mini-dock if it is closed
                const roadMenu = document.querySelector('#mapmenu li.nav-minidock.road_network');
                if (!roadMenu.classList.contains('active')) {
                    roadMenu.querySelector('a').click();
                }

                // Reactivate the checkbox to allow activating the hover tool
                const toggleHover = document.getElementById('rd_toggle_hover');
                toggleHover.removeAttribute('disabled');
            },

            'lizmapeditiongeometryupdated': function(event) {
                if (!ROAD_EDITION_REPLACING_GEOMETRY) {
                    onEditingGeometryModified(event);
                }
            },

            'lizmappopupdisplayed': function(popup, containerId) {
                // Add button to allow the user the split the chosen line at the clicked point and create two new lines
                // Get popup container
                let popupContainerId = popup.containerId;
                let popupContainer = document.getElementById(popupContainerId);
                if (!popupContainer) {
                    return true;
                }
                let featureIdInputSelector = 'div.lizmapPopupContent input.lizmap-popup-layer-feature-id';
                // For each popup, add some tools depending on the status of the authenticated user
                Array.from(popupContainer.querySelectorAll(featureIdInputSelector)).map(element => {

                    // Get layer id and feature id
                    let val = element.value;
                    let featureId = val.split('.').pop();
                    let layerId = val.replace('.' + featureId, '');

                    // Add popup buttons
                    addSplitPopupButton(element, layerId, featureId);
                    addMergePopupButton(element, layerId, featureId);
                });

            }

        });

        return true;
    }

    /**
     * Initialize the mini-dock created by the module: list of roads, buttons and map click.
     */
    async function addInterface() {
        // The close button of the mini-dock title closes it, like the button of its menu
        const closeButton = document.querySelector('#road_network .btn-roadnetwork-clear');
        if (closeButton) {
            closeButton.addEventListener('click', () => {
                document.querySelector('#button-road_network').click();
            });
        }

        // Fill the road combo box
        // The field "ordre" is based on the road_code length, which will help
        // to show the big road first (with a simple and smaller code)
        let data = await getWfsData(ROAD_ROADS_LAYER_NAME, 'id,road_code', null, 'none', ROAD_ORDER_FIELD);
        if (data && data.features && data.features.length) {
            const roadCodeList = document.getElementById('rd_road_code_list');
            data.features.forEach(feature => {
                const option = document.createElement('option');
                option.value = feature.properties.road_code;
                option.dataset.id = feature.properties.id;
                roadCodeList.appendChild(option);
            })
        }

        // Show the minidock
        document.querySelector('#mapmenu li.road_network:not(.active) a').click();

        // Activate interface elements
        // ---

        // Toggle hover button
        const toggleHover = document.getElementById('rd_toggle_hover');
        toggleHover.addEventListener('change', evt => {
            onToggleHoverChange(evt)
        });

        // Get point from reference button:
        // will center the map on the point corresponding to the references filled in the form
        // We catch the submit event of the form instead of the click event of the button
        // but we will use the submit event to get the road point from the references
        const form = document.getElementById('road_network_form');
        form.addEventListener('submit', evt => {
            evt.stopPropagation();
            evt.preventDefault();

            // Get the point from the references in the form and center the map on this point
            centerOnReferences();
        });

        // Activate the click on the map
        activateMapClickTool();
    }

    /**
     * Send a request to the web service of the module, and display an error message if it fails.
     * @param {string} method The method of the service: references, point, line, tip, split or merge
     * @param {object} parameters The parameters of the method
     * @returns {Promise<object|null>} The JSON data of the response, or null on error
     */
    async function callService(method, parameters) {
        let error = tr('error.network');
        try {
            const response = await fetch(ROAD_URLS[method], {
                method: 'POST',
                headers: {'Content-Type': 'application/json;charset=utf-8'},
                body: JSON.stringify(parameters)
            });
            const data = await response.json();
            if (response.ok) {
                return data;
            }
            error = data.error || tr('error.server');
        } catch (exception) {
            console.warn('Road network -', method, exception);
        }
        displayMessage(error, 'error', 5000);

        return null;
    }

    /**
     * Get a feature from the web service of the module, and display its geometry in the map.
     *
     * The geometries of the previous requests are removed from the map when the request is sent.
     * @param {string} method The method of the service: references, point, line or tip
     * @param {object} parameters The parameters of the method
     * @param {string} notFoundMessage Message displayed if nothing is found, empty for no message
     * @returns {Promise<object|null>} The OpenLayers feature, in the map projection, or null if nothing is found,
     *                                 or on error
     */
    async function getServiceFeature(method, parameters, notFoundMessage = '') {
        const source = ROAD_RESULT_LAYER.getSource();
        source.clear();
        const data = await callService(method, parameters);
        if (!data) {
            return null;
        }
        const [feature] = (new lizMap.ol.format.GeoJSON()).readFeatures(data, {
            dataProjection: 'EPSG:4326',
            featureProjection: lizMap.mainLizmap.projection
        });
        if (feature && feature.getGeometry()) {
            source.addFeature(feature);
            // The point is returned without road code when there is no road near it
            if (feature.get('road_code') !== null) {
                return feature;
            }
        }
        if (notFoundMessage) {
            displayMessage(notFoundMessage, 'info', 5000);
        }

        return null;
    }

    /**
     * Get the references of a point.
     * @param {number} x The X coordinate, or the longitude
     * @param {number} y The Y coordinate, or the latitude
     * @param {string|object} projection The projection of the coordinates
     * @param {string} roadCode The road code to use, or an empty string for the closest road
     * @param {string} notFoundMessage Message displayed if there is no reference, empty for no message
     * @returns {Promise<object|null>} The references, by name, or null if they are not found, or on error
     */
    async function getReferences(x, y, projection, roadCode = '', notFoundMessage = '') {
        const [longitude, latitude] = lizMap.ol.proj.transform([x, y], String(projection), 'EPSG:4326');
        const parameters = {wkt: `POINT(${longitude} ${latitude})`, road_code: roadCode};
        const feature = await getServiceFeature('references', parameters, notFoundMessage);

        return feature ? feature.getProperties() : null;
    }

    /**
     * Refresh the images of a layer in the map, after a change of its data.
     * @param {string} layerId The QGIS ID of the layer
     */
    function redrawLayer(layerId) {
        const layerConfig = lizMap.getLayerConfigById(layerId);
        const layer = layerConfig ? lizMap.mainLizmap.map.getLayerByName(layerConfig[1].name) : null;
        if (layer) {
            // A new parameter in the URL avoids the cache
            layer.getSource().updateParams({ts: Date.now()});
        }
    }

    /**
     * Get the references of a point of the map, and display them in the box of the hover tool
     * and in the form of the mini-dock.
     * @param {Array<number>} pixel The pixel coordinates in the map
     */
    async function showReferencesAtPixel(pixel) {
        const [x, y] = lizMap.mainLizmap.map.getCoordinateFromPixel(pixel);
        const refs = await getReferences(x, y, lizMap.mainLizmap.projection);

        // Box of the hover tool, if it is active
        const info = document.getElementById('rd_hover_info');
        if (info) {
            info.style.left = pixel[0] + 'px';
            info.style.top = pixel[1] + 'px';
            info.style.visibility = 'visible';
            info.innerText = !refs ? tr('hover.no.reference') : tr('hover.references', {
                road_code: refs.road_code,
                marker_code: refs.marker_code,
                abscissa: parseInt(refs.abscissa),
                offset: refs.offset,
                side: (refs.side == 'left') ? tr('hover.side.left') : tr('hover.side.right')
            });
        }

        // Form of the mini-dock, not changed while a feature is edited
        if (refs && !lizMap.editionPending) {
            const values = {
                road_code: refs.road_code,
                marker_code: refs.marker_code,
                abscissa: parseInt(refs.abscissa),
                cumulative: parseInt(refs.cumulative),
                offset: parseInt(refs.offset),
                side: refs.side == 'left' ? 'left' : 'right',
            };
            for (const [name, value] of Object.entries(values)) {
                document.getElementById(`rd_${name}`).value = value;
            }
        }
    }

    /**
     * Center the map on the point of the references of the mini-dock form.
     */
    async function centerOnReferences() {
        const parameters = getPointParameters('rd_');
        if (!parameters) {
            displayMessage(tr('info.fill.to.center'), 'info', 2000);
            return;
        }

        // Zoom on the point, at the scale of the map closest to ROAD_ZOOM_SCALE, only if no feature is edited
        const feature = await getServiceFeature('point', parameters, tr('info.point.not.found'));
        if (feature && !lizMap.editionPending) {
            zoomToPoint(feature.getGeometry().getCoordinates(), ROAD_ZOOM_SCALE);
        }
    }

    /**
     * Center the map on the given point and zoom to the scale of the map closest to the given scale.
     *
     * The scales of the map are given by the resolutions of the map view, or else by the scales
     * of the Lizmap project. If none is available, the given scale is used.
     * @param {Array<number>} center The coordinates of the point, in the map projection
     * @param {number} scale The wanted scale denominator, for example 2500 for 1:2500
     * @returns {number} The scale denominator used
     */
    function zoomToPoint(center, scale) {
        const view = lizMap.mainLizmap.map.getView();

        // Ratio between the scale denominator and the resolution of the view,
        // calculated from the current values to use the same conversion as Lizmap
        const currentScale = lizMap.mainLizmap.state.map.scaleDenominator;
        const currentResolution = view.getResolution();
        if (!currentScale || !currentResolution) {
            view.setCenter(center);
            return currentScale;
        }
        const scaleByResolution = currentScale / currentResolution;

        // Available scales: from the resolutions of the view, else from the project scales
        let scales = [];
        const resolutions = view.getResolutions();
        if (Array.isArray(resolutions) && resolutions.length) {
            scales = resolutions.map(resolution => resolution * scaleByResolution);
        } else if (lizMap.config.options && Array.isArray(lizMap.config.options.mapScales)) {
            scales = lizMap.config.options.mapScales.map(mapScale => parseFloat(mapScale));
        }
        scales = scales.filter(value => !isNaN(value) && value > 0);

        // Closest available scale
        let targetScale = scale;
        if (scales.length) {
            targetScale = scales.reduce((closest, value) => {
                return Math.abs(value - scale) < Math.abs(closest - scale) ? value : closest;
            });
        }

        // Center and zoom the map
        view.setCenter(center);
        view.setResolution(targetScale / scaleByResolution);

        return targetScale;
    }

    /**
     * Handle toggle hover button click.
     *
     * This button behaves as a toggle: when activated, it allows the user
     * to hover over the map and get the road reference at the hovered point.
     * When deactivated, it stops this behavior.
     * @param {Event} evt The change event of the checkbox
     */
    function onToggleHoverChange(evt) {
        const checkbox = evt.currentTarget;
        if (checkbox.checked) {
            activateHoverTool();
            displayMessage(tr('hover.enabled'), 'info', 5000);
        } else {
            deactivateHoverTool();
            displayMessage(tr('hover.disabled'), 'info', 1000);
        }
    }

    /**
     * Display a message, replacing the previous message of the script
     * @param {string} msg The message, which can contain HTML
     * @param {string} type The type of message: info, success, error
     * @param {number} duration The duration of the display, in milliseconds
     */
    function displayMessage(msg, type = 'info', duration=60000) {
        // Remove previous message
        let msgElt = document.getElementById('lizmap-road-message');
        if (msgElt) msgElt.remove();

        // Display new message
        lizMap.addMessage(msg, type, true, duration).attr('id','lizmap-road-message');
    }

    /**
     * Escape a text, for example the detail of a database error, to display it with displayMessage.
     * @param {string} text The text
     * @returns {string} The text without HTML
     */
    function escapeHtml(text) {
        const element = document.createElement('span');
        element.textContent = text;

        return element.innerHTML;
    }

    /**
     * Callback method to handle map pointer move events and get road references at the hovered point
     * @param {object} evt The OpenLayers pointermove event
     */
    function onPointerMove(evt) {
        // Do not send a request if the scale is too small
        if (lizMap.mainLizmap.state.map.scaleDenominator > ROAD_MIN_SCALE) {
            displayMessage(
                tr('info.zoom.in', {scale: ROAD_MIN_SCALE}),
                'info',
                3000
            );
            return;
        }

        // Get info box element
        const info = document.getElementById('rd_hover_info');

        // Cancel if the user is dragging the mouse pointer
        if (evt.dragging) {
            if (info) {
                info.innerText = '';
                info.style.visibility = 'hidden';
            }
            return;
        }

        // If currently throttled, ignore the request
        if (HOVER_WAIT) return;

        // Do no send a request if checkbox is not checked
        const checkbox = document.getElementById('rd_toggle_hover');
        if (!checkbox.checked) return;

        // Get coordinates of the hovered point and send a request to get road references at this point
        showReferencesAtPixel(evt.pixel);

        // Ignore any future requests
        HOVER_WAIT = true;
        setTimeout(function (event) {
            HOVER_WAIT = false;
        }, HOVER_WAIT_MILLISECONDS);
    }

    /**
     * Callback method to hide the hover info when the mouse leaves the map
     */
    function onPointerLeave() {
        const info = document.getElementById('rd_hover_info');
        if (info) {
            info.innerText = '';
            info.style.visibility = 'hidden';
        }
    }

    /**
     * Activate the hover tool
     */
    function activateHoverTool() {
        // Add info box
        const info = document.getElementById('rd_hover_info');
        if (!info) {
            let infoBox = document.createElement('div');
            infoBox.id = 'rd_hover_info';
            document.getElementById('map-content').appendChild(infoBox);
        }

        // Add OL pointermove event
        // We pass the function itself (not an anonymous one)
        // so that the same reference can be used to remove the listener
        lizMap.mainLizmap.map.on('pointermove', onPointerMove);

        // Remove hover info when the mouse leaves the map
        lizMap.mainLizmap.map.getViewport().addEventListener('pointerleave', onPointerLeave);

    }

    /**
     * Deactivate the hover tool
     */
    function deactivateHoverTool() {
        const info = document.getElementById('rd_hover_info');
        if (info) {
            info.remove();
        }

        // Remove OL pointermove event
        lizMap.mainLizmap.map.un('pointermove', onPointerMove);

        // Remove the pointerleave event
        lizMap.mainLizmap.map.getViewport().removeEventListener('pointerleave', onPointerLeave);
    }

    /**
     * Display the references in the form
     * when the user clicks on the map
     * @param {object} evt The OpenLayers click event
     * @returns {boolean|undefined} True if nothing is done
     */
    function onPointerClick(evt) {
        // Do not send a request if the road mini-dock is not visible
        const roadMenu = document.querySelector('#mapmenu li.nav-minidock.road_network');
        if (!roadMenu.classList.contains('active')) {
            return true;
        }

        // Do not send a request if the scale is too small
        if (lizMap.mainLizmap.state.map.scaleDenominator > ROAD_MIN_SCALE) {
            displayMessage(
                tr('info.zoom.in', {scale: ROAD_MIN_SCALE}),
                'info',
                3000
            );
            return true;
        }

        showReferencesAtPixel(evt.pixel);
    }

    /**
     * Activate the click on the map
     */
    function activateMapClickTool() {
        // We pass the function itself (not an anonymous one)
        // so that the same reference can be used to remove the listener
        lizMap.mainLizmap.map.on('click', onPointerClick);
    }

    /**
     * Deactivate the click on the map
     */
    function deactivateMapClickTool() {
        lizMap.mainLizmap.map.un('click', onPointerClick);
    }

    /**
     * Get features via WFS with a filter
     * @param {string} typename WFS layer typename
     * @param {string|null} propertyName Comma separated list of the fields to return, null for all
     * @param {string} expFilter Expression filter. Can be an empty string ''
     * @param {string} geometryFormat Format of the geometry to return: 'extent', 'geom', 'none'
     * @param {string|null} sortBy Field used to sort the features, null for no sort
     * @returns {Promise} The GeoJSON data of the features of the layer
     */
    async function getWfsData(typename, propertyName=null, expFilter=null, geometryFormat='none', sortBy=null) {
        // Build URL and parameters
        const wfsUrl = ('wms' in lizUrls) ? lizUrls.wms : lizUrls.service;

        let wfsParams = {};
        for (let param in lizMap.mainLizmap.wfs._defaultGetFeatureParameters) {
            wfsParams[param] = lizMap.mainLizmap.wfs._defaultGetFeatureParameters[param];
        }
        wfsParams['TYPENAME'] = typename;
        if (expFilter !== null) wfsParams['EXP_FILTER'] = expFilter;
        if (propertyName !== null) wfsParams['PROPERTYNAME'] = propertyName;
        if (sortBy !== null) wfsParams['SORTBY'] = sortBy;
        wfsParams['GEOMETRYNAME'] = geometryFormat;

        try {
            const response = await fetch(wfsUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(wfsParams)
            });

            if (response.status === 200) {
                // Get the JSON response
                const features = await response.json();

                return features;
            }
        } catch (error) {
            console.error("Error:", error);
        }

        return null;
    }

    /**
     * Get the parameters of the point of the references written in a form.
     *
     * The empty offset and side fields are replaced by their default values.
     * @param {string} prefix The prefix of the ids of the inputs: rd_ for the mini-dock, rd_editing_ for the editing form
     * @returns {object|null} The parameters, or null if the road, the marker or the abscissa is empty
     */
    function getPointParameters(prefix) {
        const value = name => document.getElementById(`${prefix}${name}`).value.trim();
        const parameters = {
            road_code: value('road_code'),
            marker_code: value('marker_code'),
            abscissa: value('abscissa'),
            offset: value('offset') || '0',
            side: value('side') || 'left',
        };

        return Object.values(parameters).includes('') ? null : parameters;
    }

    /**
     * Get the parameters of the line between the start and end references of the editing form.
     *
     * The references of the form are first ordered in the road direction,
     * since the user can type them or draw the line in the opposite direction.
     * @returns {object|null} The parameters, or null if a reference is empty, or if the start and the end are the same
     */
    function getLineParameters() {
        orderEditingFormLineReferences();
        const start = getPointParameters('rd_editing_');
        const endMarker = document.getElementById('rd_editing_marker_code_end').value.trim();
        const endAbscissa = document.getElementById('rd_editing_abscissa_end').value.trim();
        if (!start || endMarker === '' || endAbscissa === '') {
            return null;
        }
        if (Number(start.marker_code) == Number(endMarker) && Number(start.abscissa) == Number(endAbscissa)) {
            return null;
        }

        return {
            road_code: start.road_code,
            start_marker_code: start.marker_code,
            start_abscissa: start.abscissa,
            end_marker_code: endMarker,
            end_abscissa: endAbscissa,
            offset: start.offset,
            side: start.side,
        };
    }

    /**
     * Order the start and end references of the editing form in the road direction (start before end).
     *
     * The references of the managed lines follow the road direction,
     * like in the database functions. If the start references are after the end references,
     * for example when the line has been drawn in the opposite direction of the road,
     * the start and end marker codes and abscissas of the form are swapped.
     * @returns {boolean} True if the references have been swapped, false otherwise
     */
    function orderEditingFormLineReferences() {
        const startMarker = document.getElementById('rd_editing_marker_code');
        const startAbscissa = document.getElementById('rd_editing_abscissa');
        const endMarker = document.getElementById('rd_editing_marker_code_end');
        const endAbscissa = document.getElementById('rd_editing_abscissa_end');
        // No end references for the points
        if (!startMarker || !startAbscissa || !endMarker || !endAbscissa) {
            return false;
        }

        // Do nothing if the references are not filled in
        const values = [startMarker, startAbscissa, endMarker, endAbscissa].map(input => parseFloat(input.value));
        if (values.some(value => isNaN(value))) {
            return false;
        }
        const [startMarkerValue, startAbscissaValue, endMarkerValue, endAbscissaValue] = values;
        const mustSwap = (
            startMarkerValue > endMarkerValue
            || (startMarkerValue == endMarkerValue && startAbscissaValue > endAbscissaValue)
        );
        if (!mustSwap) {
            return false;
        }

        [startMarker.value, endMarker.value] = [endMarker.value, startMarker.value];
        [startAbscissa.value, endAbscissa.value] = [endAbscissa.value, startAbscissa.value];

        return true;
    }

    /**
     * Build the geometry of the edited feature from the references of the form: a point, or a line.
     *
     * It replaces the existing geometry of the feature, if any. A message is displayed if it cannot be built.
     * @returns {Promise<boolean>} True if the geometry has been replaced, false otherwise
     */
    async function buildEditingGeometry() {
        const change = ++ROAD_EDITION_CHANGES;

        // The references form is only added for the layers of points and lines
        const isLine = document.getElementById('rd_editing_marker_code_end') !== null;
        const parameters = isLine ? getLineParameters() : getPointParameters('rd_editing_');
        if (!parameters) {
            displayMessage(isLine ? tr('info.invalid.line.references') : tr('info.fill.to.create'), 'info', 5000);
            return false;
        }

        const feature = await getServiceFeature(isLine ? 'line' : 'point', parameters, tr('info.point.not.found'));
        if (!feature || change != ROAD_EDITION_CHANGES) {
            return false;
        }
        const wkt = (new lizMap.ol.format.WKT()).writeGeometry(feature.getGeometry(), {
            featureProjection: lizMap.mainLizmap.projection,
            dataProjection: 'EPSG:4326'
        });

        // Lizmap sends the event lizmapeditiongeometryupdated during the replacement: it must be ignored
        ROAD_EDITION_REPLACING_GEOMETRY = true;
        try {
            return replaceEditingFeatureGeometry(wkt);
        } finally {
            ROAD_EDITION_REPLACING_GEOMETRY = false;
        }
    }

    /**
     * Move the start or the end references of the form to the start or the end of their edge, or of the road,
     * then build the line.
     * @param {string} tip The references to move: start or end
     * @param {string} type The object whose start or end is used: edge or road
     */
    async function goToTip(tip, type) {
        const change = ++ROAD_EDITION_CHANGES;
        const suffix = (tip == 'start') ? '' : '_end';
        const markerInput = document.getElementById(`rd_editing_marker_code${suffix}`);
        const abscissaInput = document.getElementById(`rd_editing_abscissa${suffix}`);
        const feature = await getServiceFeature('tip', {
            road_code: document.getElementById('rd_editing_road_code').value,
            marker_code: markerInput.value,
            abscissa: abscissaInput.value,
            tip: tip,
            type: type
        }, tr('info.tip.not.found'));
        if (!feature || change != ROAD_EDITION_CHANGES) {
            return;
        }

        markerInput.value = feature.get('marker_code');
        abscissaInput.value = feature.get('abscissa');
        await buildEditingGeometry();
    }

    /**
     * Replace the editing feature geometry with the given WKT geometry
     * @param {string} wkt The WKT geometry to set as the editing feature geometry
     * @returns {boolean} True if the geometry has been set, false otherwise
     */
    function replaceEditingFeatureGeometry(wkt) {
        // Get OL 2 layer
        let editLayer = lizMap.map.getLayersByName('editLayer')[0];
        if (!editLayer) {
            return false;
        }

        // Manage edition control
        // We must deactivate the draw control for new features
        // And deactivate the modify control for existing features
        let editLayerControls = lizMap.map.getControlsBy('layer', editLayer);
        for(let c in editLayerControls) {
            let ctrl = editLayerControls[c];
            if (ctrl.active) {
                ctrl.deactivate();
            }
        }

        // Create feature from WKT
        var format = new OpenLayers.Format.WKT({
            externalProjection: 'EPSG:4326',
            internalProjection: editLayer.projection
        });
        let feat = format.read(wkt);
        if (!feat) {
            displayMessage(
                tr('info.geometry.error'),
                'error',
                3000
            );
            return false;
        }

        // Set feature id
        feat.fid = $('#edition-form-container form').find('input[name="liz_featureId"]').val();

        // Add feature
        editLayer.destroyFeatures();
        editLayer.addFeatures([feat]);

        // Resynchronize OL2 and new OL maps
        lizMap.mainLizmap.newOlMap = true;
        lizMap.mainLizmap.newOlMap = false;

        return true;
    }

    /**
     * Add interface elements to the editing form
     * to create a geometry from the references filled in the form
     *
     */
    function addBuildGeometryElements() {
        // First check the geometry type to edit
        const layerId = document.getElementById('jforms_view_edition_liz_layerId').value;
        const lizmapEditionLayer = lizMap.getLayerConfigById(layerId)[1];
        const geometryType = lizmapEditionLayer.geometryType;

        // If the geometry type is not point or line, we cannot create a geometry from the references
        if (!['point', 'line'].includes(geometryType)) {
            return;
        }

        // Create the HTML text to add above the editing form
        let html = `
        <details class="road_network_details">
        <summary>${tr('edit.title')}</summary>
        <div>
        <form id="road_network_editing_form" class="road_network_form">
        <table class="road_network_table" border="0" cellpadding="2" cellspacing="1">
            <tbody>
                <tr>
                    <th>${tr('form.road')}</th>
                    <td colspan="2">
                        <!-- We use the same datalist as the main form to avoid duplicating the list of roads -->
                        <input list="rd_road_code_list" id="rd_editing_road_code" name="rd_road_code" value="" placeholder="Ex: D1"/>
                    </td>
                </tr>
                <tr>
                    <!-- For point, only PR and abscissa are needed. For line, we need PR and abscissa for start and end points. -->
                    <th>${(geometryType == 'line') ? tr('edit.start.marker') : tr('form.marker')}</td>
                    <th>${(geometryType == 'line') ? tr('edit.start.abscissa') : tr('form.abscissa')}</td>
                    ${(geometryType == 'line') ? `<th title="${tr('edit.go.start')}">${tr('edit.start')}</th>` : '<th></th>'}
                </tr>
                <tr>
                    <td><input type="number" min="0" max="500" step="1"  id="rd_editing_marker_code" name="marker_code" value="0" placeholder="Ex: 3"/></td>
                    <td><input type="number" min="0" max="2000" step="0.1"  id="rd_editing_abscissa" name="abscissa" value="0" placeholder="Ex: 10.5"/></td>
                    <td style="vertical-align:center;">
                    ${(geometryType == 'line') ? `
                        <span class="road_network_go_to_tip edge_tip btn btn-sm"
                            id="rd_editing_go_to_start_edge"
                            title="${tr('edit.go.start.edge')}"
                        >${tr('edit.edge')}</span>
                        <span class="road_network_go_to_tip route_tip btn btn-sm"
                            id="rd_editing_go_to_start_route"
                            title="${tr('edit.go.start.road')}"
                        >${tr('form.road')}</span>
                        ` : ''}
                    </td>
                </tr>
        `;

        // Add end inputs for end PR and end abscissa for line geometry type
        if (geometryType == 'line') {
            html += `
                <tr>
                    <th>${tr('edit.end.marker')}</td>
                    <th>${tr('edit.end.abscissa')}</td>
                    <th title="${tr('edit.go.end')}">${tr('edit.end')}</th>
                </tr>
                <tr>
                    <td><input type="number" min="0" max="500" step="1"  id="rd_editing_marker_code_end" name="marker_code_end" value="0" placeholder="Ex: 5"/></td>
                    <td><input type="number" min="0" max="2000" step="0.1"  id="rd_editing_abscissa_end" name="abscissa_end" value="0" placeholder="Ex: 60"/></td>
                    <td style="vertical-align:center;">
                        <span class="road_network_go_to_tip edge_tip btn btn-sm"
                            id="rd_editing_go_to_end_edge"
                            title="${tr('edit.go.end.edge')}"
                        >${tr('edit.edge')}</span>
                        <span class="road_network_go_to_tip route_tip btn btn-sm"
                            id="rd_editing_go_to_end_route"
                            title="${tr('edit.go.end.road')}"
                        >${tr('form.road')}</span>
                    </td>
                </tr>
            `;
        }

        // Add offset and side inputs
        // They are hidden in a details block, since they are rarely modified:
        // the user can display them by clicking on the summary.
        // A details element cannot be placed between table rows,
        // so the table is closed before it, and a new table is opened after it for the buttons
        html += `
            </tbody>
        </table>
        <details class="road_network_offset_details">
            <summary>${tr('form.offset')}</summary>
            <table class="road_network_table" border="0" cellpadding="2" cellspacing="1">
                <tbody>
                    <tr>
                        <th>${tr('form.offset')}</th>
                        <th>${tr('form.side')}</th>
                        <th></th>
                    </tr>
                    <tr>
                        <td><input type="number" min="0" max="100" step="0.1" id="rd_editing_offset" name="offset" value="0" placeholder="Ex: 2.5"/></td>
                        <td>
                            <select id="rd_editing_side" name="side">
                                <option value="left" selected>${tr('form.side.left')}</option>
                                <option value="right">${tr('form.side.right')}</option>
                            </select>
                        </td>
                        <td>
                        </td>
                    </tr>
                </tbody>
            </table>
        </details>
        <table class="road_network_table" border="0" cellpadding="2" cellspacing="1">
            <tbody>
                <tr>
                    <td>
                        <button
                            id="rd_editing_reset_geometry" class="btn road_network_btn"
                            title="${tr('edit.reset.title')}">${tr('edit.reset')}</button>
                    </td>
                    <td colspan="2">
                        <button
                            id="rd_editing_build_geometry_from_references" class="btn road_network_btn"
                            style="width:100%;"
                            title="${tr('edit.create.title')}">${tr('edit.create')}</button>
                    </td>
                </tr>
            </tbody>
        </table>
        </form>
        </div>
        </details>
        `;

        // Add the HTML above the editing form
        const editingForm = document.querySelector('form#jforms_view_edition');
        editingForm.insertAdjacentHTML('beforebegin', html);

        // Set the road code, offset and side from the Lizmap editing form, for example for an existing feature,
        // so that the geometry built from the references keeps the road and the offset of the data.
        // The values missing in the Lizmap editing form, and the markers and abscissas,
        // are read from the geometry of the feature
        ROAD_EDITION_CHANGES++;
        ROAD_EDITION_DATA_REFERENCES = null;
        const lizmapRoadCodeElement = getLizmapFormRoadCodeElement(editingForm);
        ROAD_EDITION_LIZMAP_ROAD_CODE = lizmapRoadCodeElement ? lizmapRoadCodeElement.value : null;
        setEditingReferencesFromData(editingForm);
        readDataReferences(editingForm);

        // The road chosen by the user in the references form is copied in the field road_code
        // of the Lizmap editing form, so that it is saved with the geometry built on this road
        document.getElementById('rd_editing_road_code').addEventListener('change', evt => {
            setLizmapFormRoadCode(editingForm, evt.target.value);
        });

        // Catch the click event of the button-like span
        const form = document.getElementById('road_network_editing_form');

        // The values typed by the user are no longer replaced by the references of the data
        form.addEventListener('input', () => {
            ROAD_EDITION_CHANGES++;
        });
        form.querySelectorAll('span.road_network_go_to_tip').forEach(el => {
            el.addEventListener('click', evt => {
                evt.stopPropagation();
                evt.preventDefault();
                // Buttons Edge and Road of the start (rd_editing_go_to_start_*) and end references
                const tip = el.id.startsWith('rd_editing_go_to_start_') ? 'start' : 'end';
                goToTip(tip, el.classList.contains('route_tip') ? 'road' : 'edge');
            });
        })

        // We catch the references form submit event instead of the click event of the button
        form.addEventListener('submit', async evt => {
            evt.stopPropagation();
            evt.preventDefault();

            // Hide the mini-dock if it is open
            const roadMenu = document.querySelector('#mapmenu li.nav-minidock.road_network');
            if (roadMenu.classList.contains('active')) {
                roadMenu.querySelector('a').click();
            }

            // Get the clicked button
            const clickedButton = evt.submitter;
            if (!clickedButton) return;

            if (clickedButton.id == 'rd_editing_reset_geometry') {
                // Reset the geometry of the feature being edited
                const resetButton = document.getElementById('edition-geomtool-restart-drawing');
                if (resetButton) {
                    // Click the reset button to reset the geometry of the feature being edited
                    resetButton.click();
                    // Ignore the references of the removed geometry
                    ROAD_EDITION_CHANGES++;
                    // Reset the form values and the road code of the Lizmap editing form,
                    // then set again the references of the data
                    document.getElementById('road_network_editing_form').reset();
                    if (ROAD_EDITION_LIZMAP_ROAD_CODE !== null) {
                        setLizmapFormRoadCode(editingForm, ROAD_EDITION_LIZMAP_ROAD_CODE, true);
                    }
                    setEditingReferencesFromData(editingForm);
                } else {
                    console.error('Cannot find the reset button for the editing geometry');
                }
            }
            else if (clickedButton.id == 'rd_editing_build_geometry_from_references') {
                // The geometry is built on the road of the references form: keep it in the Lizmap editing form
                setLizmapFormRoadCode(editingForm, document.getElementById('rd_editing_road_code').value);

                if (await buildEditingGeometry()) {
                    displayMessage(tr('info.geometry.created'), 'info', 3000);
                }
            }
        });

    }

    /**
     * Get the element of the field road_code of the Lizmap editing form.
     *
     * It is an input, visible, read-only or hidden (widget Hidden of QGIS), or a select (value map or relation).
     * @param {HTMLFormElement|null} editingForm The Lizmap editing form
     * @returns {HTMLInputElement|HTMLSelectElement|null} The element, or null if the form has no such field
     */
    function getLizmapFormRoadCodeElement(editingForm) {
        if (!editingForm) {
            return null;
        }
        return editingForm.querySelector('input[name="road_code"], select[name="road_code"]');
    }

    /**
     * Set the field road_code of the Lizmap editing form, if any, with the given road code.
     *
     * The value is set even if the field is read-only or disabled, but it is saved only if the field
     * is editable or hidden: Lizmap ignores the read-only fields, and the browser does not send the disabled ones.
     * The events input and change are dispatched for the scripts listening to the field, like the ones of Lizmap.
     * @param {HTMLFormElement|null} editingForm The Lizmap editing form
     * @param {string} roadCode The road code
     * @param {boolean} allowEmpty True to set an empty road code, for example to restore the value of the data
     * @returns {boolean} True if the field has been changed, false otherwise
     */
    function setLizmapFormRoadCode(editingForm, roadCode, allowEmpty = false) {
        const element = getLizmapFormRoadCodeElement(editingForm);
        const value = String(roadCode ?? '').trim();
        if (!element || (!value && !allowEmpty) || element.value === value) {
            return false;
        }

        // A select accepts only the values of its options
        if (element.tagName == 'SELECT' && !Array.from(element.options).some(option => option.value === value)) {
            console.warn(`The road ${value} is not in the list of the field road_code of the editing form`);
            return false;
        }

        element.value = value;
        element.dispatchEvent(new Event('input', {bubbles: true}));
        element.dispatchEvent(new Event('change', {bubbles: true}));

        return true;
    }

    /**
     * Get the non-empty values of the fields road_code, offset and side of the Lizmap editing form.
     * @param {HTMLFormElement|null} editingForm The Lizmap editing form
     * @returns {object} The values, by field name: a missing or empty field has no key
     */
    function getLizmapFormReferences(editingForm) {
        const refs = {};
        if (!editingForm) {
            return refs;
        }

        // The fields can be inputs or selects
        const elements = {
            road_code: getLizmapFormRoadCodeElement(editingForm),
            offset: editingForm.querySelector('[name="offset"]'),
            side: editingForm.querySelector('[name="side"]'),
        };
        for (const [name, element] of Object.entries(elements)) {
            if (element && String(element.value).trim() !== '') {
                refs[name] = element.value;
            }
        }

        return refs;
    }

    /**
     * Set the inputs of the references form from the data of the edited feature.
     *
     * The fields road_code, offset and side of the Lizmap editing form are used first. The missing or empty ones
     * are replaced by the references of the geometry of the feature, read when the editing form is displayed,
     * like the marker codes and abscissas, which are always read from the geometry.
     * Then the user can still change them in the references form.
     * Invalid offset or side values are ignored: the default values of the inputs are kept.
     * @param {HTMLFormElement|null} editingForm The Lizmap editing form
     * @returns {boolean} True if a reference has been set, false otherwise
     */
    function setEditingReferencesFromData(editingForm) {
        const roadCodeInput = document.getElementById('rd_editing_road_code');
        const offsetInput = document.getElementById('rd_editing_offset');
        const sideInput = document.getElementById('rd_editing_side');
        if (!editingForm || !roadCodeInput || !offsetInput || !sideInput) {
            return false;
        }

        // Fields of the Lizmap editing form first, else references of the geometry of the feature
        const refs = Object.assign({}, ROAD_EDITION_DATA_REFERENCES || {}, getLizmapFormReferences(editingForm));
        let isSet = false;

        // Road code: copied as is
        if ('road_code' in refs) {
            roadCodeInput.value = refs.road_code;
            isSet = true;
        }

        // Offset: a positive number, with a comma or a dot as decimal separator
        if ('offset' in refs) {
            const offset = parseFloat(String(refs.offset).trim().replace(',', '.'));
            if (!isNaN(offset) && offset >= 0) {
                offsetInput.value = offset;
                isSet = true;
            }
        }

        // Side: only left or right are allowed
        if ('side' in refs) {
            const side = String(refs.side).trim().toLowerCase();
            if (['left', 'right'].includes(side)) {
                sideInput.value = side;
                isSet = true;
            }
        }

        // Marker codes and abscissas of the point, or of the start and end of the line
        for (const name of ['marker_code', 'abscissa', 'marker_code_end', 'abscissa_end']) {
            const input = document.getElementById(`rd_editing_${name}`);
            if (input && name in refs) {
                input.value = refs[name];
                isSet = true;
            }
        }

        // Display the offset block when the data has an offset, so that the user sees it
        if (parseFloat(offsetInput.value) > 0) {
            const offsetDetails = document.querySelector('details.road_network_offset_details');
            if (offsetDetails) {
                offsetDetails.open = true;
            }
        }

        return isSet;
    }

    /**
     * Get the point at the middle of the length of a line.
     *
     * For a multiline, the length is the sum of the lengths of its parts, without the gaps between them.
     * @param {object} geometry The OpenLayers 2 linestring or multilinestring
     * @returns {object|null} The OpenLayers 2 point, or null if the line has no vertex
     */
    function getLineMiddlePoint(geometry) {
        const parts = geometry.CLASS_NAME == 'OpenLayers.Geometry.MultiLineString' ? geometry.components : [geometry];
        const vertices = geometry.getVertices();
        if (!vertices.length) {
            return null;
        }

        // Walk along the segments of the parts, until half of the length
        let remaining = parts.reduce((sum, part) => sum + part.getLength(), 0) / 2;
        for (const part of parts) {
            for (let i = 1; i < part.components.length; i++) {
                const a = part.components[i - 1];
                const b = part.components[i];
                const length = a.distanceTo(b);
                if (length > 0 && length >= remaining) {
                    const ratio = remaining / length;
                    return new OpenLayers.Geometry.Point(a.x + (b.x - a.x) * ratio, a.y + (b.y - a.y) * ratio);
                }
                remaining -= length;
            }
        }

        // Line without length: its first vertex
        return vertices[0].clone();
    }

    /**
     * Get the references of the start and the end of a line, in the road direction.
     *
     * They are read on the given road, or on the closest road of the first vertex of the line.
     * The line may have been drawn in the direction opposite to the road: the references are then swapped.
     * @param {object} line The OpenLayers 2 linestring or multilinestring
     * @param {string|object} projection The projection of the line
     * @param {string} roadCode The road code to use, or an empty string
     * @param {string} notFoundMessage Message displayed if there is no reference, empty for no message
     * @returns {Promise<object|null>} The road code, the marker codes and the abscissas, by name of input,
     *                                 or null if they are not found
     */
    async function getLineReferences(line, projection, roadCode, notFoundMessage = '') {
        const vertices = line.getVertices();
        const tips = [vertices[0], vertices[vertices.length - 1]];

        // Same road for both tips
        let lineRoadCode = roadCode;
        if (!lineRoadCode) {
            const refs = await getReferences(tips[0].x, tips[0].y, projection, '', notFoundMessage);
            if (!refs) {
                return null;
            }
            lineRoadCode = refs.road_code;
        }
        const tipReferences = await Promise.all(
            tips.map(tip => getReferences(tip.x, tip.y, projection, lineRoadCode, notFoundMessage))
        );
        if (tipReferences.includes(null)) {
            return null;
        }

        const [start, end] = tipReferences.sort((a, b) => a.marker_code - b.marker_code || a.abscissa - b.abscissa);
        return {
            road_code: lineRoadCode,
            marker_code: start.marker_code,
            abscissa: start.abscissa,
            marker_code_end: end.marker_code,
            abscissa_end: end.abscissa,
        };
    }

    /**
     * Read the references of the geometry of the edited feature, and fill the references form with them.
     *
     * The references of the point, or of the middle of the line, give the road code, offset and side
     * used when the Lizmap editing form has no such fields: the middle of a line is rarely on an intersection,
     * unlike its start. The road code of the Lizmap editing form is used, if any.
     * The offset and the abscissas are rounded to the step of their inputs (0.1 m).
     * If the user has already changed the form or the geometry, the references are only kept for the button Reset.
     * @param {HTMLFormElement} editingForm The Lizmap editing form
     */
    async function readDataReferences(editingForm) {
        // Only for an existing feature, whose geometry is in the OpenLayers 2 editing layer
        const featureIdInput = editingForm.querySelector('input[name="liz_featureId"]');
        const editLayer = lizMap.map.getLayersByName('editLayer')[0];
        const feature = editLayer ? editLayer.features[0] : null;
        if (!featureIdInput || !featureIdInput.value || !feature || !feature.geometry) {
            return;
        }
        const change = ROAD_EDITION_CHANGES;
        const geometry = feature.geometry.clone();
        const isPoint = geometry.CLASS_NAME.endsWith('Point');
        const point = isPoint ? geometry.getVertices()[0] : getLineMiddlePoint(geometry);
        if (!point) {
            return;
        }

        // Road code, offset and side, then start and end of the line on this road
        const roadCode = getLizmapFormReferences(editingForm).road_code || '';
        const refs = await getReferences(point.x, point.y, editLayer.projection, roadCode);
        if (!refs) {
            return;
        }
        const markers = isPoint
            ? {marker_code: refs.marker_code, abscissa: refs.abscissa}
            : await getLineReferences(geometry, editLayer.projection, roadCode || refs.road_code);

        // The form may have been closed or replaced since the first request
        if (!editingForm.isConnected) {
            return;
        }
        const data = {road_code: refs.road_code, offset: refs.offset, side: refs.side, ...markers};
        for (const name of ['offset', 'abscissa', 'abscissa_end']) {
            if (name in data) {
                data[name] = Math.round(data[name] * 10) / 10;
            }
        }
        ROAD_EDITION_DATA_REFERENCES = data;
        if (change == ROAD_EDITION_CHANGES) {
            setEditingReferencesFromData(editingForm);
        }
    }

    /**
     * Write the references of the geometry changed by the user in the references form,
     * then build the geometry again from them, so that it follows the road.
     *
     * The offset and the side are not changed, to let the user decide.
     * @param {object} event The event lizmapeditiongeometryupdated of Lizmap
     */
    async function onEditingGeometryModified(event) {
        // No references form for the polygons
        const roadCodeInput = document.getElementById('rd_editing_road_code');
        if (!lizMap.editionPending || !roadCodeInput) {
            return;
        }
        const change = ++ROAD_EDITION_CHANGES;

        // Road of the references form, else of the Lizmap editing form, else the closest one
        const editingForm = document.querySelector('form#jforms_view_edition');
        const roadCode = roadCodeInput.value || getLizmapFormReferences(editingForm).road_code || '';

        // References of the point, or of the start and the end of the line
        const geometry = event.geometry;
        const projection = `EPSG:${event.srid}`;
        const message = tr('info.geometry.not.created');
        const [point] = geometry.getVertices();
        const refs = geometry.CLASS_NAME.endsWith('Point')
            ? await getReferences(point.x, point.y, projection, roadCode, message)
            : await getLineReferences(geometry, projection, roadCode, message);
        if (!refs || change != ROAD_EDITION_CHANGES) {
            return;
        }

        roadCodeInput.value = refs.road_code;
        for (const name of ['marker_code', 'abscissa', 'marker_code_end', 'abscissa_end']) {
            const input = document.getElementById(`rd_editing_${name}`);
            if (input) {
                input.value = parseInt(refs[name]);
            }
        }
        await buildEditingGeometry();
    }

    /**
     * Check if the user has all the given editing capabilities for a layer
     *
     * The editing configuration only contains the layers
     * the authenticated user is allowed to edit.
     * @param {string} layerId The layer ID
     * @param {Array<string>} capabilities The needed capabilities, among
     *                                     createFeature, modifyAttribute, modifyGeometry, deleteFeature
     * @returns {boolean} True if the user has all the capabilities
     */
    function hasEditionCapabilities(layerId, capabilities) {
        if (!lizMap.mainLizmap.edition || !lizMap.mainLizmap.edition.hasEditionLayers) {
            return false;
        }

        // Get the layer edition configuration
        const getLayerConfig = lizMap.getLayerConfigById(layerId);
        if (!getLayerConfig) return false;
        const editionLayerConfig = lizMap.config.editionLayers[getLayerConfig[1].name];
        if (!editionLayerConfig || !editionLayerConfig.capabilities) return false;

        return capabilities.every(capability => editionLayerConfig.capabilities[capability] == 'True');
    }

    /**
     * Split a line at a point, then refresh its layer, or display the error.
     * @param {string} layerId The layer ID
     * @param {number} featureId The feature ID
     * @param {string} wkt The WKT of the point, in EPSG:4326
     */
    async function splitLine(layerId, featureId, wkt) {
        const result = await callService('split', {layer_id: layerId, feature_id: featureId, wkt: wkt});
        if (!result) {
            return;
        }
        if (result.status != 'success') {
            displayMessage(tr('action.split.error', {detail: escapeHtml(result.message)}), 'error', 10000);
            return;
        }
        displayMessage(tr('action.split.done'), 'success', 5000);
        ROAD_RESULT_LAYER.getSource().clear();
        lizMap.mainLizmap.map.clearHighlightFeatures();
        redrawLayer(layerId);
    }

    /**
     * Merge two lines, then refresh their layer, or display the error.
     * @param {string} layerId The layer ID
     * @param {number} featureId The feature chosen first, which is kept
     * @param {number} otherFeatureId The feature merged with it, which is deleted
     */
    async function mergeLines(layerId, featureId, otherFeatureId) {
        setMergeLines(layerId, featureId, otherFeatureId);
        const result = await callService('merge', {
            layer_id: layerId,
            feature_id_a: featureId,
            feature_id_b: otherFeatureId
        });

        if (result && result.status == 'success') {
            displayMessage(tr('action.merge.done'), 'success', 5000);
            lizMap.mainLizmap.map.clearHighlightFeatures();
            redrawLayer(layerId);

            // Clean the popup : keep only the merged feature (to avoid issues)
            document.querySelectorAll(`div.lizmapPopupSingleFeature[data-layer-id="${layerId}"]:not([data-feature-id="${featureId}"])`).forEach(elt => {
                elt.remove();
            });
        } else if (result) {
            displayMessage(tr('action.merge.error', {detail: escapeHtml(result.message)}), 'error', 10000);
        }

        setMergeLines();
    }

    /**
     * Choose the lines to merge, see ROAD_MERGE_LINES_STATE, then refresh the merge buttons of the popup.
     * @param {string|null} layerId The layer ID, or null to forget the chosen lines
     * @param {number|null} featureIdA The feature chosen first
     * @param {number|null} featureIdB The feature to merge with it, once the merge is running
     */
    function setMergeLines(layerId = null, featureIdA = null, featureIdB = null) {
        ROAD_MERGE_LINES_STATE.layer_id = layerId;
        ROAD_MERGE_LINES_STATE.feature_id_a = featureIdA;
        ROAD_MERGE_LINES_STATE.feature_id_b = featureIdB;
        refreshMergeButtons();
    }

    /**
     * Set the text and the state of all the merge buttons of the popup from the chosen lines.
     *
     * Once a first line is chosen, the buttons of the other layers are hidden.
     */
    function refreshMergeButtons() {
        const {layer_id: layerId, feature_id_a: featureIdA, feature_id_b: featureIdB} = ROAD_MERGE_LINES_STATE;
        document.querySelectorAll('button.road_network_btn[data-action-name="merge_selected_lines"]').forEach(button => {
            const isChosen = button.dataset.layerId == layerId && button.dataset.featureId == featureIdA;
            let state = 'choose';
            if (featureIdB !== null) {
                state = 'running';
            } else if (isChosen) {
                state = 'chosen';
            } else if (featureIdA !== null) {
                state = 'with';
            }
            button.innerText = tr(ROAD_MERGE_LINES_BUTTONS[state].text);
            button.title = tr(ROAD_MERGE_LINES_BUTTONS[state].title);
            button.disabled = state == 'running';
            button.classList.toggle('active', isChosen);
            button.style.display = (layerId !== null && button.dataset.layerId != layerId) ? 'none' : '';
        });
    }

    /**
     * Choose the clicked line as the first one to merge, cancel this choice, or merge the line with the first one.
     * @param {string} layerId The layer ID
     * @param {number} featureId The feature ID
     */
    function onMergeButtonClick(layerId, featureId) {
        const firstFeatureId = ROAD_MERGE_LINES_STATE.feature_id_a;
        if (firstFeatureId === null) {
            setMergeLines(layerId, featureId);
        } else if (featureId == firstFeatureId || !confirm(tr('action.merge.confirm'))) {
            setMergeLines();
        } else {
            mergeLines(layerId, firstFeatureId, featureId);
        }
    }

    /**
     * Add split buttons for a given linestring layer feature popup
     * @param {HTMLElement} element Popup element
     * @param {string} layerId The layer ID
     * @param {number} featureId The feature ID
     * @returns {boolean} Always true, to go on with the other features of the popup
     */
    function addSplitPopupButton(element, layerId, featureId) {
        // Only for the lines of the managed objects
        if (!ROAD_LINE_LAYER_IDS.includes(layerId)) return true;

        // Hide the button of the Lizmap action replaced by the module, if the project still has an actions file
        const originalBt = element.parentNode.querySelector('button[value^="split_line_by_point"]');
        if (originalBt) originalBt.remove();

        // Do not add the button if the user does not have the needed editing rights on the layer
        // Splitting a line modifies the feature geometry and creates a new feature
        if (!hasEditionCapabilities(layerId, ROAD_SPLIT_NEEDED_RIGHTS)) {
            return true;
        }

        // Add a button to allow the user to split the line at the clicked point
        const button = document.createElement('button');
        button.classList.add('btn', 'road_network_btn');
        button.innerHTML = tr('action.split.title');
        button.setAttribute('title', tr('action.split.title'));
        button.dataset.actionName = 'split_line_by_point';
        button.addEventListener('click', function(evt) {
            evt.preventDefault();
            evt.stopPropagation();

            // Confirm with the user
            if (!confirm(tr('action.split.confirm'))) {
                return;
            }

            // Get the red point displayed in the map
            const feature = ROAD_RESULT_LAYER.getSource().getFeatures().find(
                item => item.getGeometry() && item.getGeometry().getType() == 'Point'
            );
            if (!feature) {
                displayMessage(
                    tr('info.split.no.point', {panel: tr('dock.title')}),
                    'info',
                    3000
                );
                return;
            }
            const geometry = feature.getGeometry();
            const WKTformat = new lizMap.ol.format.WKT();
            const projOptions = {
                featureProjection: lizMap.mainLizmap.projection,
                dataProjection: 'EPSG:4326'
            };
            const wkt = WKTformat.writeGeometry(geometry, projOptions);

            splitLine(layerId, featureId, wkt);
        });
        element.parentNode.appendChild(button);

        return true;
    }

    /**
     * Add merge button for a given linestring layer feature popup
     * @param {HTMLElement} element Popup element
     * @param {string} layerId The layer ID
     * @param {number} featureId The feature ID
     * @returns {boolean} Always true, to go on with the other features of the popup
     */
    function addMergePopupButton(element, layerId, featureId) {
        // Only for the lines of the managed objects
        if (!ROAD_LINE_LAYER_IDS.includes(layerId)) return true;

        // Do not add the button if the user does not have the needed editing rights on the layer
        // Merging two lines modifies the geometry of one feature and deletes the other one
        if (!hasEditionCapabilities(layerId, ROAD_MERGE_NEEDED_RIGHTS)) {
            return true;
        }

        const button = document.createElement('button');
        button.classList.add('btn', 'road_network_btn');
        button.dataset.actionName = 'merge_selected_lines';
        button.dataset.layerId = layerId;
        button.dataset.featureId = featureId;
        button.addEventListener('click', evt => {
            evt.preventDefault();
            evt.stopPropagation();
            onMergeButtonClick(layerId, parseInt(featureId));
        });
        element.parentNode.appendChild(button);
        refreshMergeButtons();

        return true;
    }

    /**
     * Replace the {name} placeholders of a text by their values.
     * @param {string} text The text with placeholders
     * @param {object} params The values of the placeholders, by name
     * @returns {string} The text with the values
     */
    function replacePlaceholders(text, params) {
        let replaced = text;
        for (const key in params) {
            replaced = replaced.replaceAll(`{${key}}`, params[key]);
        }
        return replaced;
    }

    /**
     * Get the text of the given key in the language of the user, and replace its {name} placeholders.
     *
     * The texts are given by the module in roadNetworkConfig.dict, from the file locales/dictionary.
     * The key itself is returned if it is not found.
     * @param {string} key The key of the text, for example form.road
     * @param {object} params The values of the placeholders, by name
     * @returns {string} The translated text
     */
    function tr(key, params = {}) {
        return replacePlaceholders(ROAD_DICT[key] ?? key, params);
    }

    /**
     * Wait for lizMap and mainLizmap objects to be available
     * @returns {Promise<boolean>} Resolved with true once the objects are available
     */
    function waitForObject() {
        return new Promise((resolve) => {
            const intervalId = setInterval(() => {
                if (lizMap && lizMap.mainLizmap && lizMap.mainLizmap.map) {
                    clearInterval(intervalId);
                    resolve(true);
                }
            }, 200); // Check every 200 milliseconds for availability of listed objects
        });
    }

    // Start when lizMap and mainLizmap are available
    waitForObject().then(() => {
        init();
    });

    return {};

}();
