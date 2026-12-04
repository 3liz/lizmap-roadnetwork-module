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
    // QGIS ID of the edges layer, on which the Lizmap actions are run
    const ROAD_EDGES_LAYER_ID = ROAD_CONFIG.edgesLayerId;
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

    // Texts in the language of the user, by key, and texts of the Lizmap actions, by English text
    const ROAD_DICT = ROAD_CONFIG.dict || {};
    const ROAD_ACTION_TEXTS = ROAD_CONFIG.texts || {};

    const ROAD_MERGE_LINES_STATE = {
        'layer_id': null,
        'feature_id_a': null,
        'feature_id_b': null
    };

    // Text and title of the merge button for each step
    // They are translated by translateMergeLinesButtons() once the translations are loaded
    const ROAD_MERGE_LINES_BUTTONS = {
        0: {
            'text': 'merge.choose',
            'title': 'merge.choose.title'
        },
        1: {
            'text': 'merge.with.chosen',
            'title': 'merge.with.chosen.title'
        },
        2: {
            'text': 'merge.running',
            'title': 'merge.running.title'
        },
        3: {
            'text': 'merge.chosen',
            'title': 'merge.chosen.title'
        }
    };

    // Hover related variables
    let HOVER_WAIT = false;
    let HOVER_WAIT_MILLISECONDS = 200;
    let HOVER_PIXEL = null;

    // Global variable to indicate if we are waiting for the point geometry in the editing form
    let ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM = false;

    // State of the references form in the edition form
    // We have a state variable to know it the references in the form has been filled
    // by the action get_references_from_point
    let ROAD_EDITION_FORM_REFERENCES_FILLED = {
        start: false,
        end: false
    };
    // Global variable to indicate that the geometry is being built from the references,
    // to avoid infinite loops when the editing geometry is modified
    let ROAD_EDITION_FORM_AUTO_GEOM = false;

    // References of the geometry of the edited feature, read when the editing form is displayed, null if not read:
    // road code, offset and side (used when the Lizmap editing form has no such fields), marker codes and abscissas
    let ROAD_EDITION_DATA_REFERENCES = null;
    // Start and end points of the edited line (WKT in EPSG:4326), and their references once received
    let ROAD_EDITION_DATA_LINE = null;
    // True once the user has changed the geometry or the references form: the references of the data
    // received later are kept for the button Reset, but no longer set in the form
    let ROAD_EDITION_CHANGED_BY_USER = false;
    // Value of the field road_code of the Lizmap editing form when the form is displayed, null without such field:
    // restored by the button Reset, since the road chosen in the references form is copied in this field
    let ROAD_EDITION_LIZMAP_ROAD_CODE = null;
    // Vertex numbers given to the action get_references_from_point to read the references of the edited feature:
    // the point, or the middle of the line, for the road, then the start and end of the line
    const DATA_VERTEX_NUMBERS = {road: -2, start: -3, end: -4};

    /**
     * Initialize the tool
     * @returns {boolean} True when initialized
     */
    function init() {
        // console.log('lizRoadNetwork initialized');
        // Add interface
        addInterface();

        // Listen to Lizmap events
        lizMap.events.on({
            'minidockopened': function(evt) {
                // console.log(evt);
                if (evt.id == 'road_network') activateMapClickTool();
            },

            'minidockclosed': function(evt) {
                // console.log(evt);
                if (evt.id == 'road_network') {
                    deactivateMapClickTool();
                    lizMap.mainLizmap.action.resetLizmapAction();

                    // Deactivate the hover tool: it must not send requests when the mini-dock is closed,
                    // for example when the print tool is opened
                    const toggleHover = document.getElementById('rd_toggle_hover');
                    if (toggleHover && toggleHover.checked) {
                        toggleHover.checked = false;
                        deactivateHoverTool();
                    }
                }
                if (evt.id == 'edition') {
                    // Reactivate the checkbox to allow activating the hover tool when the edition form is closed
                    const toggleHover = document.getElementById('rd_toggle_hover');
                    toggleHover.removeAttribute('disabled');
                }
            },

            'actionResultReceived': function(evt){
                // Translate the message displayed by Lizmap, if any
                translateActionMessage(evt);

                if (evt.action.name == 'get_references_from_point') {
                    // References of the geometry of the edited feature, or of a point of the map
                    const firstFeature = evt.features && evt.features.length ? evt.features[0] : null;
                    const vertexNumber = firstFeature ? firstFeature.getProperties().vertex_number : null;
                    if (Object.values(DATA_VERTEX_NUMBERS).includes(vertexNumber)) {
                        onDataReferencesReceived(evt);
                    } else {
                        onGetReferencesFromPointReceived(evt);
                    }
                } else if (
                    evt.action.name == 'get_road_point_from_reference'
                ) {
                    onGetRoadGeometryFromReferenceReceived(evt);

                } else if (
                    evt.action.name == 'get_edge_start_or_end_tip_from_references'
                ) {
                    onGetEdgeStartOrEndTipFromReferencesReceived(evt);
                } else if (
                    evt.action.name == 'get_road_substring_from_references'
                ) {
                    onGetRoadGeometryFromReferenceReceived(evt);
                } else if (
                    evt.action.name == 'split_line_by_point'
                ) {
                    // Clear the hightlighted features
                    lizMap.mainLizmap.map.clearHighlightFeatures();
                } else if (
                    evt.action.name == 'merge_selected_lines'
                ) {
                    // Clear the hightlighted features
                    lizMap.mainLizmap.map.clearHighlightFeatures();

                    // Get object layer and feature ids
                    // The feature chosen first (A) is kept, the feature B has been deleted
                    const featureId = ROAD_MERGE_LINES_STATE.feature_id_a;
                    const layerId = ROAD_MERGE_LINES_STATE.layer_id;

                    // Clean the popup : keep only the merged feature (to avoid issues)
                    document.querySelectorAll(`div.lizmapPopupSingleFeature[data-layer-id="${layerId}"]:not([data-feature-id="${featureId}"])`).forEach(elt => {
                        elt.remove();
                    });

                    // Refresh the visible button to its initial state
                    document.querySelectorAll(`button.road_network_btn[data-action-name="${evt.action.name}"]`).forEach(bt => {
                        bt.innerText = ROAD_MERGE_LINES_BUTTONS[0].text;
                        bt.title = ROAD_MERGE_LINES_BUTTONS[0].title;
                        bt.disabled = false;
                        bt.classList.toggle('active', false);
                    });

                    // Clear merge line global object
                    ROAD_MERGE_LINES_STATE.layer_id = null;
                    ROAD_MERGE_LINES_STATE.feature_id_a = null;
                    ROAD_MERGE_LINES_STATE.feature_id_b = null;

                }
            },

            'lizmapeditionformdisplayed': function(event) {
                // Ajout du formulaire de création de géométrie à partir des références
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

            'lizmapeditionfeaturecreated': function(event) {
                // Show the mini-dock if it is closed
                const roadMenu = document.querySelector('#mapmenu li.nav-minidock.road_network');
                if (!roadMenu.classList.contains('active')) {
                    roadMenu.querySelector('a').click();
                }

                // Reactivate the checkbox to allow activating the hover tool when the edition form is closed
                const toggleHover = document.getElementById('rd_toggle_hover');
                toggleHover.removeAttribute('disabled');
            },

            'lizmapeditionfeaturemodified': function(event) {
                // Show the mini-dock if it is closed
                const roadMenu = document.querySelector('#mapmenu li.nav-minidock.road_network');
                if (!roadMenu.classList.contains('active')) {
                    roadMenu.querySelector('a').click();
                }

                // Reactivate the checkbox to allow activating the hover tool when the edition form is closed
                const toggleHover = document.getElementById('rd_toggle_hover');
                toggleHover.removeAttribute('disabled');
            },

            'lizmapeditiongeometryupdated': function(event) {
                // console.log(event);
                if (ROAD_EDITION_FORM_AUTO_GEOM == false) {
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
        // but we will use the submit event to trigger the Lizmap action to get the road point from the references
        const form = document.getElementById('road_network_form');
        form.addEventListener('submit', evt => {
            evt.stopPropagation();
            evt.preventDefault();

            // Get the point from the references in the form and center the map on this point
            getRoadPointFromReferences('main');
        });

        // Activate the click on the map
        activateMapClickTool();
    }

    /**
     * Display road references when received from the Lizmap action
     * @param {object} evt The actionResultReceived event of the action get_references_from_point
     */
    function onGetReferencesFromPointReceived(evt) {
        // Get info box element
        const info = document.getElementById('rd_hover_info');

        // Display the result or a message
        if (info) {
            info.style.left = HOVER_PIXEL[0] + 'px';
            info.style.top = HOVER_PIXEL[1] + 'px';
            info.style.visibility = 'visible';
        }

        // If the Lizmap action returned a feature with road references
        if (
            evt
            && evt.features && evt.features.length == 1
            && evt.features[0].getProperties().road_code !== null
        ) {
            // Create references string
            const refs = evt.features[0].getProperties();
            const refsString = tr('hover.references', {
                road_code: refs.road_code,
                marker_code: refs.marker_code,
                abscissa: parseInt(refs.abscissa),
                offset: refs.offset,
                side: (refs.side == 'left') ? tr('hover.side.left') : tr('hover.side.right')
            });

            // Display it on the map if info is active
            if (info) {
                info.innerText = refsString;
            }

            // Change the main form values if we are not in the context of the editing form
            const vertex_number = refs['vertex_number'];
            if (!lizMap.editionPending && vertex_number == -1) {
                const formInputs = ['road_code', 'marker_code', 'abscissa', 'cumulative', 'offset', 'side'];
                formInputs.forEach(inputName => {
                    const input = document.getElementById(`rd_${inputName}`);
                    if (!input) return;
                    input.value = refs[inputName];
                    if (inputName == 'abscissa' || inputName == 'cumulative' || inputName == 'offset') {
                        input.value = parseInt(refs[inputName]);
                    }
                    if (inputName == 'side') {
                        input.value = (refs[inputName] == 'left') ? 'left' : 'right';
                    }
                })
            }

            // Add the point WKT in a hidden input to be able to use it
            const wktFormat = new lizMap.ol.format.WKT();
            // clone feature to avoid modifying the original one
            const feature = evt.features[0];
            const clonedFeature = feature.clone();
            const clonedGeometry = clonedFeature.getGeometry();
            clonedGeometry.transform(lizMap.mainLizmap.projection, 'EPSG:4326');
            const wkt = wktFormat.writeGeometry(clonedGeometry);
            document.getElementById('rd_point_wkt').value = wkt;

            // If the editing form is opened, we fill the editing form with the references found at the clicked point
            if (lizMap.editionPending) {
                // Fields to fill in the editing form. We add a suffix "_end" for the end vertex if needed
                // We do not fill the offset & side fields to let the user decide
                const editingFormInputs = ['road_code', 'marker_code', 'abscissa'];
                editingFormInputs.forEach(inputName => {
                    const suffix = (vertex_number == 0) ? '' : '_end';
                    const inputId = `rd_editing_${inputName}${suffix}`;
                    const input = document.getElementById(inputId);
                    if (!input) {
                        // console.log('* Input not found in editing form', inputId);
                        return;
                    }
                    // console.log('* Filling input', inputId, 'with value', refs[inputName], 'in editing form');
                    if (inputName == 'abscissa') {
                        input.value = parseInt(refs[inputName]);
                    } else if (inputName == 'side') {
                        input.value = (refs[inputName] == 'left') ? 'left' : 'right';
                    } else {
                        input.value = refs[inputName];
                    }
                })

                // Set the global variable to indicate that the references in the editing form have been filled
                if (vertex_number == -1 || vertex_number == 0) {
                    ROAD_EDITION_FORM_REFERENCES_FILLED.start = true;
                } else if (vertex_number == 1) {
                    ROAD_EDITION_FORM_REFERENCES_FILLED.end = true;
                }

                // Once the references of the first and last vertices of a line have been received,
                // order them in the road direction: the line may have been drawn in the opposite direction
                if (ROAD_EDITION_FORM_REFERENCES_FILLED.start && ROAD_EDITION_FORM_REFERENCES_FILLED.end) {
                    orderEditingFormLineReferences();
                }
            }

        } else {
            // No data found
            if (info) {
                info.innerText = tr('hover.no.reference');
            }
        }
    }

    /**
     * Update the start or end references written in the editing form
     * when receiving the references of the closest edge start or end point from the Lizmap action
     * @param {Event} evt The actionResultReceived event of the action get_edge_start_or_end_tip_from_references
     */
    function onGetEdgeStartOrEndTipFromReferencesReceived(evt) {
        if (
            evt
            && evt.features && evt.features.length == 1
            && evt.features[0].getGeometry()
        ) {
            const feature = evt.features[0];
            const start_or_end = feature.getProperties().start_or_end;
            const marker_code = feature.getProperties().marker_code;
            const abscissa = feature.getProperties().abscissa;
            // console.log('onGetEdgeStartOrEndTipFromReferencesReceived', start_or_end, marker_code, abscissa);

            // Edit the editing form inputs with the received references
            const suffix = (start_or_end == 'start') ? '' : '_end';
            const markerInput = document.getElementById(`rd_editing_marker_code${suffix}`);
            const abscissaInput = document.getElementById(`rd_editing_abscissa${suffix}`);
            if (markerInput) {
                markerInput.value = marker_code;
            }
            if (abscissaInput) {
                abscissaInput.value = abscissa;
            }

            // Trigger the Lizmap action to get the road substring between the start and end references
            ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM = true;
            getRoadSubstringFromReferences();
        } else {
            // Display a message to the user
            displayMessage(
                tr('info.tip.not.found'),
                'info',
                3000
            );
        }
    }

    /**
     * Do some specific actions after receiving
     * the geometry point or linestring feature corresponding
     * from the get_road_point_from_reference action
     * @param {Event} evt The actionResultReceived event of the action
     */
    function onGetRoadGeometryFromReferenceReceived(evt) {
        if (
            evt
            && evt.features && evt.features.length == 1
            && evt.features[0].getGeometry()
        ) {
            const feature = evt.features[0];
            const clonedFeature = feature.clone();
            const clonedGeometry = clonedFeature.getGeometry();
            if (!clonedGeometry) {
                return;
            }
            const wktFormat = new lizMap.ol.format.WKT();
            // Clone geometry to avoid modifying the original one
            const featureWkt = wktFormat.writeGeometry(
                clonedGeometry.transform(lizMap.mainLizmap.projection, 'EPSG:4326')
            );

            // Zoom to the geometry only if we are not in editing context
            if (!lizMap.editionPending) {
                if (featureWkt.startsWith('POINT')) {
                    // Store the point WKT in a hidden input to be able to use it
                    document.getElementById('rd_point_wkt').value = featureWkt;

                    // Zoom on the point, at the scale of the map closest to ROAD_ZOOM_SCALE
                    const center = feature.getGeometry().flatCoordinates;
                    zoomToPoint(center, ROAD_ZOOM_SCALE);
                } else {
                    // Zoom to the geometry extent for linestrings
                    const extent = feature.getGeometry().getExtent();
                    lizMap.mainLizmap.map.getView().fit(extent, {
                        size: lizMap.mainLizmap.map.getSize(),
                        maxZoom: 20
                    });
                }
            }

            // If we are in the context of the editing form, force OL maps synchronization
            if (lizMap.editionPending && lizMap.mainLizmap.newOlMap == false) {
                lizMap.mainLizmap.newOlMap = true;
                lizMap.mainLizmap.newOlMap = false;
            }

            // If we are waiting for the point geometry in the editing form,
            // it means that the user wants to create a point geometry
            // from the references filled in the form.
            // So we set the geometry of the feature being edited with the received point geometry.
            if (ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM) {
                replaceEditingFeatureGeometry(featureWkt);
                // Reset the global variable to indicate that we are no longer waiting for the geometry
                ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM = false;
            }

            // Deactivate the global variable to avoid infinite loops
            // when the editing geometry is modified
            if (ROAD_EDITION_FORM_AUTO_GEOM) {
                ROAD_EDITION_FORM_AUTO_GEOM = false;
            }
        } else {
            // console.log('No geometry found for these references');
            // Display a message to the user
            displayMessage(
                tr('info.point.not.found'),
                'info',
                3000
            );
        }

        // Reset the global variable
        ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM = false;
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

        // Store pixel and target in global variables
        HOVER_PIXEL = evt.pixel;

        // Get coordinates of the hovered point and send a request to get road references at this point
        getReferencesFromPixel(HOVER_PIXEL);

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

        // console.log('onPointerClick', evt.pixel);
        getReferencesFromPixel(evt.pixel);
    }

    /**
     * Activate the click on the map
     */
    function activateMapClickTool() {
        // console.log('activateMapClickTool');
        // We pass the function itself (not an anonymous one)
        // so that the same reference can be used to remove the listener
        lizMap.mainLizmap.map.on('click', onPointerClick);
    }

    /**
     * Deactivate the click on the map
     */
    function deactivateMapClickTool() {
        // console.log('deactivateMapClickTool');
        lizMap.mainLizmap.map.un('click', onPointerClick);
    }


    /**
     * Get the references for the given OpenLayer pixel coords
     *
     * This method uses the Lizmap action get_references_from_point
     * to request references from the database.
     *
     * The returned values are displayed depending on the context
     * @param {Array<number>} pixel The pixel coordinates in the map
     */
    function getReferencesFromPixel(pixel) {

        // Get coordinates of the hovered point and send a request to get road references at this point
        let coords = lizMap.mainLizmap.map.getCoordinateFromPixel(pixel);
        const transform = lizMap.ol.proj.getTransform(lizMap.mainLizmap.projection, 'EPSG:4326');
        // Clone object to avoid modifying the original coordinates
        let newCoords = coords.slice();
        newCoords = transform(newCoords);
        // We use -1 in the Z coordinate to differentiate from the actions run from the editing form with linestrings
        const wkt = `POINT(${newCoords[0]} ${newCoords[1]})`
        document.getElementById('rd_point_wkt').value = wkt;

        lizMap.mainLizmap.action.runLizmapAction(
            'get_references_from_point',
            'layer',
            ROAD_EDGES_LAYER_ID,
            null,
            wkt,
            {"vertex_number": -1, "road_code": ""}
        );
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
     * Create a object containing the needed parameters to send to the Lizmap action
     * from the given references
     * @param {object} refs An object containing the references: road_code, marker_code, abscissa, offset, side
     * @returns {object} An object with the needed parameters
     */
    function buildActionParametersFromReferences(refs) {
        if (!refs.road_code || !refs.marker_code || !refs.abscissa) {
            return null;
        }
        const keys = ['road_code', 'marker_code', 'abscissa', 'offset', 'side'];
        const expectedLength = keys.length;
        let refItems = [];
        let params = {};
        keys.forEach(key => {
            let paramValue = '';
            let inputValue = refs[key] ?? '0';
            if (key == 'road_code') {
                const road_code_id = document.querySelector(`#rd_road_code_list option[value=${inputValue}]`).dataset.id;
                paramValue = road_code_id;
            } else {
                paramValue = inputValue;
            }
            refItems.push(`${paramValue}`);
            params[key] = paramValue;
        });
        if (refItems.length != expectedLength) {
            return null;
        }

        return params;
    }

    /**
     * Create the objects containing the parametres to send to the Lizmap action
     * from the given form values
     *
     * It returns an object, or null if one of the required fields
     * (road_code, marker_code, abscissa) is empty.
     * Empty offset and side fields are replaced by their default values.
     * @param {string} sourceForm The source form: 'editing' or 'main'. Default is 'main'.
     * @returns {object | null} The action parameters, or null if a required field is empty
     */
    function buildActionParametersFromForm(sourceForm = 'main') {
        const inputs = ['road_code', 'marker_code', 'abscissa', 'offset', 'side'];
        const requiredInputs = ['road_code', 'marker_code', 'abscissa'];
        // Default values for the optional fields
        let refs = {
            road_code: '',
            marker_code: '',
            abscissa: '',
            offset: '0',
            side: 'left'
        };
        const prefix = (sourceForm == 'editing') ? 'rd_editing_' : 'rd_';
        let missingRequired = false;
        inputs.forEach(inputName => {
            const inputElement = document.getElementById(`${prefix}${inputName}`);
            const inputValue = inputElement ? inputElement.value.trim() : '';
            if (inputValue === '') {
                if (requiredInputs.includes(inputName)) {
                    missingRequired = true;
                }
                return;
            }
            refs[inputName] = inputValue;
        });
        if (missingRequired) {
            return null;
        }

        return refs
    }

    /**
     * Get the point coordinates from the references in the form.
     *
     * Depending on the source form, center the map on this point
     * or set the geometry of the feature being edited with this point.
     * @param {string} sourceForm The source form: 'editing' or 'main'. Default is 'main'.
     */
    function getRoadPointFromReferences(sourceForm = 'main') {
        // Create a fake WKT Linestring containing the form values as Y coordinates
        const actionParams = buildActionParametersFromForm(sourceForm);
        if (!actionParams) {
            const message = (sourceForm == 'editing')
                ? tr('info.fill.to.create')
                : tr('info.fill.to.center');
            displayMessage(
                message,
                'info',
                2000
            );
            // No action will be run, so we are no longer waiting for the geometry
            ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM = false;
            return;
        }

        lizMap.mainLizmap.action.runLizmapAction(
            'get_road_point_from_reference',
            'layer',
            ROAD_EDGES_LAYER_ID,
            null,
            null,
            actionParams
        );
    }

    /**
     * Get the road substring linestring from the given two references
     */
    function getRoadSubstringFromReferences() {

        // Line geometry
        // Order the start and end references of the form in the road direction,
        // since the user can type them or draw the line in the opposite direction
        orderEditingFormLineReferences();

        // Get start and end references from the form
        const startReferences = {
            road_code: document.getElementById('rd_editing_road_code').value,
            marker_code: document.getElementById('rd_editing_marker_code').value,
            abscissa: document.getElementById('rd_editing_abscissa').value,
            offset: document.getElementById('rd_editing_offset').value,
            side: document.getElementById('rd_editing_side').value,
        };
        const endReferences = {
            road_code: document.getElementById('rd_editing_road_code').value,
            marker_code: document.getElementById('rd_editing_marker_code_end').value,
            abscissa: document.getElementById('rd_editing_abscissa_end').value,
            offset: 0,
            side: 'left',
        };

        // Do not continue if the references for end and start are not for the same road
        if (startReferences.road_code && endReferences.road_code && startReferences.road_code != endReferences.road_code) {
            displayMessage(
                tr('info.same.road'),
                'info',
                5000
            );
            return;
        }

        // Get the fake WKT for start and end references. If they are the same, do not continue
        const paramsA = buildActionParametersFromReferences(startReferences);
        const paramsB = buildActionParametersFromReferences(endReferences);
        // Compare the values, not the objects. Offset and side are not compared
        // because they are not used for the end references
        const sameReferences = (
            paramsA && paramsB
            && paramsA.road_code == paramsB.road_code
            && parseInt(paramsA.marker_code) == parseInt(paramsB.marker_code)
            && parseFloat(paramsA.abscissa) == parseFloat(paramsB.abscissa)
        );
        if (!paramsA || !paramsB || sameReferences) {
            displayMessage(
                tr('info.invalid.line.references'),
                'info',
                5000
            );
            console.log('Invalid references for end & start point', startReferences, endReferences);

            return;
        }

        // Build the action parameters
        // The start and end references have been ordered in the road direction above
        const actionParams = {
            road_code: startReferences.road_code,
            start_marker_code: startReferences.marker_code,
            start_abscissa: startReferences.abscissa,
            end_marker_code: endReferences.marker_code,
            end_abscissa: endReferences.abscissa,
            offset: startReferences.offset,
            side: startReferences.side
        };

        // Run the Lizmap action to get the road substring between point A and point B
        lizMap.mainLizmap.action.runLizmapAction(
            'get_road_substring_from_references',
            'layer',
            ROAD_EDGES_LAYER_ID,
            null,
            null,
            actionParams
        );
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
     * Set the editing form geometry from the references filled in the form.
     *
     * This will replace the existing geometry of the feature being edited, if any.
     * The geometry is set later, when the result of the Lizmap action is received.
     * @returns {boolean|undefined} False if the geometry cannot be built, undefined once the action is run
     */
    function setEditingGeometryFromReferences() {
        // We first check that the user is currently editing a feature
        if (!lizMap.editionPending) {
            return false;
        }

        // First check the geometry type to edit
        const layerId = document.getElementById('jforms_view_edition_liz_layerId').value;
        // const featureId = document.getElementById('jforms_view_edition_liz_featureId').value;
        const lizmapEditionLayer = lizMap.getLayerConfigById(layerId)[1];
        const geometryType = lizmapEditionLayer.geometryType;

        // If the geometry type is not point or line, we cannot create a geometry from the references
        if (!['point', 'line'].includes(geometryType)) {
            displayMessage(
                tr('info.geometry.type', {geometry_type: geometryType}),
                'error',
                5000
            );

            return false;
        }

        // For point geometry type, we use the Lizmap get_road_point_from_reference action
        // that will return the WKT of the point corresponding to the references filled in the form.
        // For line geometry type, we must get the WKT by using a dedicated Lizmap action
        // that will return the WKT of the line between start and end references.
        ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM = true;
        if (geometryType == 'point') {
            // Run the action to get the point WKT from the form references
            // We use a global variable so that the callback of the action
            // knows that we are waiting for the point geometry to set it in the editing form
            getRoadPointFromReferences('editing');
        } else {
            getRoadSubstringFromReferences();
        }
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
        ROAD_EDITION_DATA_REFERENCES = null;
        ROAD_EDITION_DATA_LINE = null;
        ROAD_EDITION_CHANGED_BY_USER = false;
        const lizmapRoadCodeElement = getLizmapFormRoadCodeElement(editingForm);
        ROAD_EDITION_LIZMAP_ROAD_CODE = lizmapRoadCodeElement ? lizmapRoadCodeElement.value : null;
        setEditingReferencesFromData(editingForm);
        readEditingReferencesFromGeometry(editingForm);

        // The road chosen by the user in the references form is copied in the field road_code
        // of the Lizmap editing form, so that it is saved with the geometry built on this road
        document.getElementById('rd_editing_road_code').addEventListener('change', evt => {
            setLizmapFormRoadCode(editingForm, evt.target.value);
        });

        // Catch the click event of the button-like span
        const form = document.getElementById('road_network_editing_form');

        // The values typed by the user are no longer replaced by the references of the data
        form.addEventListener('input', () => {
            ROAD_EDITION_CHANGED_BY_USER = true;
        });
        form.querySelectorAll('span.road_network_go_to_tip').forEach(el => {
            el.addEventListener('click', evt => {
                // Both buttons Edge and Road of the start references:
                // rd_editing_go_to_start_edge & rd_editing_go_to_start_route
                const isStart = el.id.startsWith('rd_editing_go_to_start_');
                const tipType = el.classList.contains('route_tip') ? 'route' : 'edge';
                // Get the references for the start or the end edge references of the given reference
                evt.stopPropagation();
                evt.preventDefault();
                const roadCode = document.getElementById('rd_editing_road_code').value;
                const markerCode = isStart ? document.getElementById('rd_editing_marker_code').value : document.getElementById('rd_editing_marker_code_end').value;
                const abscissa = isStart ? document.getElementById('rd_editing_abscissa').value : document.getElementById('rd_editing_abscissa_end').value;
                const start_or_end = isStart ? 'start' : 'end';
                const tip_type = tipType;

                const actionParams = {
                    road_code: roadCode,
                    marker_code: markerCode,
                    abscissa: abscissa,
                    start_or_end: start_or_end,
                    tip_type: tip_type
                };
                // Run the Lizmap action to get the start or end edge references from the given reference
                lizMap.mainLizmap.action.runLizmapAction(
                    'get_edge_start_or_end_tip_from_references',
                    'layer',
                    ROAD_EDGES_LAYER_ID,
                    null,
                    null,
                    actionParams
                );

            });
        })

        // We catch the references form submit event instead of the click event of the button
        form.addEventListener('submit', evt => {
            // console.log('FORM SUBMITTED', evt);
            evt.stopPropagation();
            evt.preventDefault();

            // Hide the mini-dock if it is open
            const roadMenu = document.querySelector('#mapmenu li.nav-minidock.road_network');
            if (roadMenu.classList.contains('active')) {
                roadMenu.querySelector('a').click();
            }

            // Get the clicked button
            const clickedButton = evt.submitter;
            // console.log('Clicked button', clickedButton);
            if (!clickedButton) return false;

            if (clickedButton.id == 'rd_editing_reset_geometry') {
                // Reset the geometry of the feature being edited
                const resetButton = document.getElementById('edition-geomtool-restart-drawing');
                if (resetButton) {
                    // Click the reset button to reset the geometry of the feature being edited
                    resetButton.click();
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

                // Get the geometry from the form references
                // depending on the type of the feature being edited (point or line),
                // we need different references
                let setGeometry = setEditingGeometryFromReferences();
                if (setGeometry) {
                    // Display a message to the user
                    displayMessage(
                        tr('info.geometry.created'),
                        'info',
                        3000
                    );
                }
            }

            // Prevent the form from being submitted to the server
            return false;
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
     * Get the WKT of a point in EPSG:4326.
     * @param {object} point The OpenLayers 2 point
     * @param {object} projection The projection of the point
     * @returns {string} The WKT of the point
     */
    function pointToWkt(point, projection) {
        const clonedPoint = point.clone();
        clonedPoint.transform(projection, 'EPSG:4326');
        return `POINT(${clonedPoint.x} ${clonedPoint.y})`;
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
     * Run the Lizmap action get_references_from_point for the references of the edited feature.
     * @param {string} wkt The WKT of the point, in EPSG:4326
     * @param {number} vertexNumber The vertex number, among DATA_VERTEX_NUMBERS, returned with the references
     * @param {string} roadCode The road code to use, or an empty string for the closest road
     */
    function runDataReferencesAction(wkt, vertexNumber, roadCode) {
        lizMap.mainLizmap.action.runLizmapAction(
            'get_references_from_point',
            'layer',
            ROAD_EDGES_LAYER_ID,
            null,
            wkt,
            {"vertex_number": vertexNumber, "road_code": roadCode}
        );
    }

    /**
     * Read the references of the geometry of the edited feature, to fill the references form.
     *
     * The references of the point, or of the middle of the line, give the road code, offset and side
     * used when the Lizmap editing form has no such fields: the middle of a line is rarely on an intersection,
     * unlike its start. The road code of the Lizmap editing form is used, if any.
     * For a line, the references of its start and end are then read on this road, see onDataReferencesReceived.
     * @param {HTMLFormElement|null} editingForm The Lizmap editing form
     * @returns {boolean} True if the references have been asked, false otherwise
     */
    function readEditingReferencesFromGeometry(editingForm) {
        // Only for an existing feature
        const featureIdInput = editingForm ? editingForm.querySelector('input[name="liz_featureId"]') : null;
        if (!featureIdInput || !featureIdInput.value) {
            return false;
        }

        // Geometry of the edited feature, in the OpenLayers 2 editing layer
        const editLayer = lizMap.map.getLayersByName('editLayer')[0];
        const feature = editLayer && editLayer.features.length ? editLayer.features[0] : null;
        if (!feature || !feature.geometry) {
            return false;
        }
        const geometry = feature.geometry;
        const vertices = geometry.getVertices();
        if (!vertices.length) {
            return false;
        }
        const roadCode = getLizmapFormReferences(editingForm).road_code || '';

        // Point: its references give all the references of the data
        if (['OpenLayers.Geometry.Point', 'OpenLayers.Geometry.MultiPoint'].includes(geometry.CLASS_NAME)) {
            runDataReferencesAction(pointToWkt(vertices[0], editLayer.projection), DATA_VERTEX_NUMBERS.road, roadCode);
            return true;
        }

        // Line: keep its start and end, the first vertex of the first part and the last vertex of the last part,
        // then read the references of its middle
        ROAD_EDITION_DATA_LINE = {
            start: pointToWkt(vertices[0], editLayer.projection),
            end: pointToWkt(vertices[vertices.length - 1], editLayer.projection),
            refs: {},
        };
        const middle = getLineMiddlePoint(geometry);
        runDataReferencesAction(pointToWkt(middle, editLayer.projection), DATA_VERTEX_NUMBERS.road, roadCode);

        return true;
    }

    /**
     * Keep the references of the geometry of the edited feature, and set the references form.
     *
     * The references of the point, or of the middle of the line, give the road code, offset and side,
     * and the marker code and abscissa of a point. For a line, the references of its start and end
     * are then asked on the road of the data, and kept in the road direction once both are received.
     * The offset and the abscissas are rounded to the step of their inputs (0.1 m).
     * @param {object} evt The actionResultReceived event of the action get_references_from_point
     * @returns {boolean} True if references have been received, false otherwise
     */
    function onDataReferencesReceived(evt) {
        if (
            !lizMap.editionPending
            || !evt.features || evt.features.length != 1
            || evt.features[0].getProperties().road_code === null
        ) {
            return false;
        }
        const refs = evt.features[0].getProperties();
        const round = value => Math.round(parseFloat(value) * 10) / 10;
        const editingForm = document.querySelector('form#jforms_view_edition');

        // References of the point, or of the middle of the line: road code, offset and side
        if (refs.vertex_number == DATA_VERTEX_NUMBERS.road) {
            ROAD_EDITION_DATA_REFERENCES = {
                road_code: refs.road_code,
                offset: round(refs.offset),
                side: refs.side,
            };

            // Line: references of its start and end, on the road of the Lizmap editing form or of its middle
            if (ROAD_EDITION_DATA_LINE) {
                const roadCode = getLizmapFormReferences(editingForm).road_code || refs.road_code;
                runDataReferencesAction(ROAD_EDITION_DATA_LINE.start, DATA_VERTEX_NUMBERS.start, roadCode);
                runDataReferencesAction(ROAD_EDITION_DATA_LINE.end, DATA_VERTEX_NUMBERS.end, roadCode);
            } else {
                ROAD_EDITION_DATA_REFERENCES.marker_code = refs.marker_code;
                ROAD_EDITION_DATA_REFERENCES.abscissa = round(refs.abscissa);
            }
            if (!ROAD_EDITION_CHANGED_BY_USER) {
                setEditingReferencesFromData(editingForm);
            }
            return true;
        }

        // References of the start or the end of the line: wait for both
        if (!ROAD_EDITION_DATA_LINE || !ROAD_EDITION_DATA_REFERENCES) {
            return false;
        }
        const tip = (refs.vertex_number == DATA_VERTEX_NUMBERS.start) ? 'start' : 'end';
        ROAD_EDITION_DATA_LINE.refs[tip] = [refs.marker_code, round(refs.abscissa)];
        const {start, end} = ROAD_EDITION_DATA_LINE.refs;
        if (!start || !end) {
            return true;
        }

        // Start and end in the road direction: the line may have been drawn in the opposite direction
        const [first, last] = (start[0] > end[0] || (start[0] == end[0] && start[1] > end[1])) ? [end, start] : [start, end];
        Object.assign(ROAD_EDITION_DATA_REFERENCES, {
            marker_code: first[0],
            abscissa: first[1],
            marker_code_end: last[0],
            abscissa_end: last[1],
        });
        if (!ROAD_EDITION_CHANGED_BY_USER) {
            setEditingReferencesFromData(editingForm);
        }

        return true;
    }

    /**
     * Get references when the user modifies the geometry of the feature being edited.
     * @param {object} event The event object from the OpenLayers modify control
     */
    function onEditingGeometryModified(event) {
        ROAD_EDITION_FORM_REFERENCES_FILLED.start = false;
        ROAD_EDITION_FORM_REFERENCES_FILLED.end = false;
        if (!lizMap.editionPending) {
            return;
        }

        // The references of the data received later must not replace the ones of the modified geometry
        ROAD_EDITION_CHANGED_BY_USER = true;

        // Get the edition layer config from the lizMap config
        const lizmapEditionLayer = lizMap.getLayerConfigById(event.layerId)[1];
        const editionLayerConfig = lizMap.config.editionLayers[lizmapEditionLayer.name];
        var geometryType = editionLayerConfig.geometryType; // point or line

        // Get the geometry of the feature being edited
        const geom = event.geometry;
        const clonedGeom = geom.clone();
        clonedGeom.transform("EPSG:"+event.srid, 'EPSG:4326');

        // Get Lizmap editing form road_code value to use it in the Lizmap action parameters
        const editingForm = document.querySelector('form#jforms_view_edition');
        const editingFormRoadCodeElt = getLizmapFormRoadCodeElement(editingForm);
        let editingFormRoadCode = '';
        let searchedRoadCode = '';
        if (editingFormRoadCodeElt) {
            // console.log('onEditing - Set road_code from Lizmap editing form', editingFormRoadCodeElt.value);
            // Set the road_code in the form to the value from the Lizmap editing form
            editingFormRoadCode = editingFormRoadCodeElt.value;
            searchedRoadCode = editingFormRoadCode;
        }
        const roadCodeElement = document.getElementById('rd_editing_road_code');
        if (roadCodeElement) {
            if (
                (searchedRoadCode && roadCodeElement.value && roadCodeElement.value != searchedRoadCode)
                ||
                (!searchedRoadCode && roadCodeElement.value)
            ) {
                searchedRoadCode = roadCodeElement.value;
                // console.log('onEditing - new form wins', searchedRoadCode);
            }
        }
        // console.log('onEditing - Get references from geometry modification, geometry type:', geometryType, 'road_code:', searchedRoadCode);

        // Depending on the geometry type, we get the coordinates of the point or the first and last vertex of the line
        if (geometryType == 'point') {
            // Get the point coordinates
            const wkt = `POINT(${clonedGeom.x} ${clonedGeom.y})`;
            // console.log('Feature modified, point geometry WKT:', wkt);
            lizMap.mainLizmap.action.runLizmapAction(
                'get_references_from_point',
                'layer',
                ROAD_EDGES_LAYER_ID,
                null,
                wkt,
                {"vertex_number": 0, "road_code": searchedRoadCode}
            );

        } else if (geometryType == 'line') {
            // It depends on the type : MULTI or simple
            let firstWkt = '';
            let lastWkt = '';
            if (clonedGeom.CLASS_NAME == 'OpenLayers.Geometry.MultiLineString') {
                // console.log('Feature modified, line geometry is a MultiLineString with', clonedGeom.components.length, 'components');
                // Get the line first and last vertex coordinates
                // We use the third coordinate to indicate the order of the vertex: 0 for first, 1 for last
                const firstVertex = clonedGeom.components[0].components[0];
                const lastVertex = clonedGeom.components[clonedGeom.components.length - 1].components[clonedGeom.components[clonedGeom.components.length - 1].components.length - 1];
                firstWkt = `POINT(${firstVertex.x} ${firstVertex.y})`;
                lastWkt = `POINT(${lastVertex.x} ${lastVertex.y})`;
            } else {
                // console.log('Feature modified, line geometry is a LineString with', clonedGeom.components.length, 'components');
                // Get the line first and last vertex coordinates
                // We use the third coordinate to indicate the order of the vertex: 0 for first, 1 for last
                const firstVertex = clonedGeom.components[0];
                const lastVertex = clonedGeom.components[clonedGeom.components.length - 1];
                firstWkt = `POINT(${firstVertex.x} ${firstVertex.y})`;
                lastWkt = `POINT(${lastVertex.x} ${lastVertex.y})`;
            }

            if (!firstWkt || !lastWkt) {
                // console.log('Feature modified, line geometry is invalid, cannot get first and last vertex WKT');
                return;
            }
            console.log('Feature modified, line geometry first vertex WKT:', firstWkt, 'last vertex WKT:', lastWkt);

            // console.log('Feature modified, line first vertex WKT:', firstWkt);
            lizMap.mainLizmap.action.runLizmapAction(
                'get_references_from_point',
                'layer',
                ROAD_EDGES_LAYER_ID,
                null,
                firstWkt,
                {"vertex_number": 0, "road_code": searchedRoadCode}
            );
            // console.log('Feature modified, line last vertex WKT:', lastWkt);
            lizMap.mainLizmap.action.runLizmapAction(
                'get_references_from_point',
                'layer',
                ROAD_EDGES_LAYER_ID,
                null,
                lastWkt,
                {"vertex_number": 1, "road_code": searchedRoadCode}
            );
        }

        // Do no nothing if the geometry has been build from the WKT received
        // It prevents the infinite loop when the user modifies the geometry and the references are filled in the form
        if (ROAD_WAIT_FOR_GEOMETRY_IN_EDITING_FORM) {
            return;
        }

        // Create the geometry once the references have been filled in the form.
        // We wait for the references to be filled in the form before getting the geometry,
        // because the get_references_from_point action is asynchronous
        // and we cannot guarantee that the references will be filled in the form before we get the geometry.
        // We do it only if the linestring
        const refForm = document.getElementById('road_network_editing_form');
        if (!refForm) {
            // console.log('References form not found, cannot get the geometry from the references');
            return;
        }

        // Recreate the geometry every time it has been modified, but only if the references have been filled in the form.
        // Only loop 10 times because the loop will not end if the user modifies the geometry with a node outside the 50m
        const maxAttempts = 20;
        let attempts = 0;
        const intervalId = setInterval(() => {
            // Abort if we reach the maximum number of attempts
            if (attempts >= maxAttempts) {
                clearInterval(intervalId);
                // console.log('Max attempts reached, aborting');

                // Display a message to the user
                displayMessage(
                    tr('info.geometry.not.created'),
                    'info',
                    5000
                );
                return;
            }

            // Set the geometry from the references only if the references have been filled in the form
            if (!ROAD_EDITION_FORM_AUTO_GEOM
                && (
                    (geometryType == 'point' && ROAD_EDITION_FORM_REFERENCES_FILLED.start)
                    ||
                    (geometryType == 'line' && ROAD_EDITION_FORM_REFERENCES_FILLED.start && ROAD_EDITION_FORM_REFERENCES_FILLED.end)
                )
            ) {
                clearInterval(intervalId);
                // console.log('References filled in the form, now we can get the geometry from the references');
                ROAD_EDITION_FORM_AUTO_GEOM = true;
                setEditingGeometryFromReferences();
            }
            // else {
            //     console.log('Waiting for references to be filled in the form before getting the geometry');
            //     console.log('max Attempts left:', maxAttempts-attempts);
            // }
            attempts++;
        }, 100);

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
     * Add split buttons for a given linestring layer feature popup
     * @param {HTMLElement} element Popup element
     * @param {string} layerId The layer ID
     * @param {number} featureId The feature ID
     * @returns {boolean} Always true, to go on with the other features of the popup
     */
    function addSplitPopupButton(element, layerId, featureId) {
        // Do not use the buttons for the edges layer
        if (layerId == ROAD_EDGES_LAYER_ID) return true;

        // Get Lizmap layer configuration to check the geometry type of the layer
        const getLayerConfig = lizMap.getLayerConfigById(layerId);
        if (!getLayerConfig) return true;
        if (getLayerConfig[1].geometryType != 'line') return true;

        // Get action configuration
        const actionConfig = lizMap.mainLizmap.action.getActionItemByName('split_line_by_point', 'feature');
        if (!actionConfig) {
            return true;
        }
        const actionLayers = actionConfig.layers;
        if (!actionLayers || !actionLayers.includes(layerId)) {
            return true;
        }

        // Hide original toolbar action button with value beginning by split_line_by_point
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
        button.innerHTML = actionConfig.title;
        button.setAttribute('title', actionConfig.title);
        button.dataset.actionName = 'split_line_by_point';
        button.addEventListener('click', function(evt) {
            evt.preventDefault();
            evt.stopPropagation();

            // Confirm with the user
            if ('confirm' in actionConfig) {
                if (!confirm(actionConfig.confirm)) {
                    return;
                }
            }

            // Get action feature geometry
            const getActionFeatures = lizMap.mainLizmap.action.actionLayer.getSource().getFeatures();
            if (!getActionFeatures || getActionFeatures.length == 0) {
                displayMessage(
                    tr('info.split.no.point', {panel: tr('dock.title')}),
                    'info',
                    3000
                );
                return;
            }
            const feature = getActionFeatures[0];
            const geometry = feature.getGeometry();
            const WKTformat = new lizMap.ol.format.WKT();
            const projOptions = {
                featureProjection: lizMap.mainLizmap.projection,
                dataProjection: 'EPSG:4326'
            };
            const wkt = WKTformat.writeGeometry(geometry, projOptions);

            // Run Lizmap action
            lizMap.mainLizmap.action.runLizmapAction(
                'split_line_by_point',
                'feature',
                layerId,
                featureId,
                wkt
            );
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
        // Do not use the buttons for the edges layer
        if (layerId == ROAD_EDGES_LAYER_ID) return true;

        // Get Lizmap layer configuration to check the geometry type of the layer
        const getLayerConfig = lizMap.getLayerConfigById(layerId);
        if (!getLayerConfig) return true;
        if (getLayerConfig[1].geometryType != 'line') return true;

        // Get action configuration
        const actionConfig = lizMap.mainLizmap.action.getActionItemByName('merge_selected_lines', 'layer');
        if (!actionConfig) {
            return true;
        }
        const actionLayers = actionConfig.layers;
        if (!actionLayers || !actionLayers.includes(layerId)) {
            return true;
        }

        // Do not add the button if the user does not have the needed editing rights on the layer
        // Merging two lines modifies the geometry of one feature and deletes the other one
        if (!hasEditionCapabilities(layerId, ROAD_MERGE_NEEDED_RIGHTS)) {
            return true;
        }

        // Get current step
        let currentStep = 0;
        if (ROAD_MERGE_LINES_STATE.feature_id_a > 0) {
            currentStep = (ROAD_MERGE_LINES_STATE.feature_id_b > 0) ? 2 : 1;
        }

        // Do not add a button if the first feature has already been chosen
        if (currentStep > 0 && layerId != ROAD_MERGE_LINES_STATE.layer_id) return true;

        // Add a button to allow the user to select then the selected features
        const button = document.createElement('button');
        button.classList.add('btn', 'road_network_btn');
        button.dataset.actionName = 'merge_selected_lines';
        button.disabled = false;
        if (currentStep == 2) {
            button.disabled = true;
        }
        button.innerText = ROAD_MERGE_LINES_BUTTONS[currentStep].text;
        button.setAttribute('title', ROAD_MERGE_LINES_BUTTONS[currentStep].title);
        button.classList.toggle('active', false);
        button.dataset.currentStep = currentStep;
        button.dataset.layerId = layerId;
        button.dataset.featureId = parseInt(featureId);
        if (featureId == ROAD_MERGE_LINES_STATE.feature_id_a) {
            button.innerText = ROAD_MERGE_LINES_BUTTONS[3].text;
            button.title = ROAD_MERGE_LINES_BUTTONS[3].title;
            button.classList.toggle('active', true);
        }

        button.addEventListener('click', function(evt) {
            evt.preventDefault();
            evt.stopPropagation();

            const clickedButton = evt.currentTarget;
            const clickedLayerId = clickedButton.dataset.layerId;
            const clickedFeatureId = clickedButton.dataset.featureId;
            // console.log('DEBUT ROAD_MERGE_LINES_STATE = ', ROAD_MERGE_LINES_STATE);

            // Get current step when clicking
            let stepBeforeClick = 0;
            if (ROAD_MERGE_LINES_STATE.feature_id_a > 0) {
                stepBeforeClick = (ROAD_MERGE_LINES_STATE.feature_id_b > 0) ? 2 : 1;
            }

            if (stepBeforeClick == 0) {
                // Set state
                ROAD_MERGE_LINES_STATE.layer_id = clickedButton.dataset.layerId;
                ROAD_MERGE_LINES_STATE.feature_id_a = parseInt(clickedButton.dataset.featureId);
                ROAD_MERGE_LINES_STATE.feature_id_b = null;

                // Change button
                clickedButton.innerText = ROAD_MERGE_LINES_BUTTONS[3].text;
                clickedButton.title = ROAD_MERGE_LINES_BUTTONS[3].title;
                clickedButton.classList.toggle('active', true);

                // Change other buttons of the same action and layer
                document.querySelectorAll('button.road_network_btn[data-action-name="merge_selected_lines"]').forEach(otherButton => {
                    if (otherButton.dataset.layerId != clickedLayerId) return true;
                    if (otherButton.dataset.featureId == clickedFeatureId) return true;
                    otherButton.innerText = ROAD_MERGE_LINES_BUTTONS[1].text;
                    otherButton.title = ROAD_MERGE_LINES_BUTTONS[1].title;
                    otherButton.classList.toggle('active', false);
                });

            } else if (stepBeforeClick == 1) {
                // Set state depending on the feature Id clicked
                if (clickedButton.dataset.featureId == ROAD_MERGE_LINES_STATE.feature_id_a) {
                    // If it is the same, cancel the operation
                    // Set state
                    ROAD_MERGE_LINES_STATE.layer_id = null;
                    ROAD_MERGE_LINES_STATE.feature_id_a = null;
                    ROAD_MERGE_LINES_STATE.feature_id_b = null;
                    // Change button
                    clickedButton.innerText = ROAD_MERGE_LINES_BUTTONS[0].text;
                    clickedButton.title = ROAD_MERGE_LINES_BUTTONS[0].title;
                    clickedButton.classList.toggle('active', false);
                    // Change other buttons of the same action and layer
                    document.querySelectorAll('button.road_network_btn[data-action-name="merge_selected_lines"]').forEach(otherButton => {
                        if (otherButton.dataset.layerId != clickedLayerId) return true;
                        if (otherButton.dataset.featureId == clickedFeatureId) return true;
                        otherButton.innerText = ROAD_MERGE_LINES_BUTTONS[0].text;
                        otherButton.title = ROAD_MERGE_LINES_BUTTONS[0].title;
                        otherButton.classList.toggle('active', false);
                    });
                } else {
                    // Run the action
                    ROAD_MERGE_LINES_STATE.feature_id_b = parseInt(clickedButton.dataset.featureId);

                    // Change button
                    clickedButton.innerText = ROAD_MERGE_LINES_BUTTONS[2].text;
                    clickedButton.title = ROAD_MERGE_LINES_BUTTONS[2].title;
                    clickedButton.disabled = true;
                    clickedButton.classList.toggle('active', true);
                    // Change other buttons of the same action and layer
                    document.querySelectorAll('button.road_network_btn[data-action-name="merge_selected_lines"]').forEach(otherButton => {
                        if (otherButton.dataset.layerId != clickedLayerId) return true;
                        otherButton.innerText = ROAD_MERGE_LINES_BUTTONS[2].text;
                        otherButton.title = ROAD_MERGE_LINES_BUTTONS[2].title;
                        otherButton.disabled = true;
                        otherButton.classList.toggle('active', true);
                    });

                    // Confirm with the user
                    if ('confirm' in actionConfig) {
                        if (!confirm(actionConfig.confirm)) {
                            // If it is the same, cancel the operation
                            // Set state
                            ROAD_MERGE_LINES_STATE.layer_id = null;
                            ROAD_MERGE_LINES_STATE.feature_id_a = null;
                            ROAD_MERGE_LINES_STATE.feature_id_b = null;
                            // Change button
                            clickedButton.innerText = ROAD_MERGE_LINES_BUTTONS[0].text;
                            clickedButton.title = ROAD_MERGE_LINES_BUTTONS[0].title;
                            clickedButton.classList.toggle('active', false);
                            // Change other buttons of the same action and layer
                            document.querySelectorAll('button.road_network_btn[data-action-name="merge_selected_lines"]').forEach(otherButton => {
                                if (otherButton.dataset.layerId != clickedLayerId) return true;
                                if (otherButton.dataset.featureId == clickedFeatureId) return true;
                                otherButton.innerText = ROAD_MERGE_LINES_BUTTONS[0].text;
                                otherButton.title = ROAD_MERGE_LINES_BUTTONS[0].title;
                                otherButton.classList.toggle('active', false);
                            });

                            return;
                        }
                    }

                    // Run Lizmap action
                    const actionOptions = {
                        'feature_id_a': ROAD_MERGE_LINES_STATE.feature_id_a,
                        'feature_id_b': ROAD_MERGE_LINES_STATE.feature_id_b
                    };
                    lizMap.mainLizmap.action.runLizmapAction(
                        'merge_selected_lines',
                        'layer',
                        clickedLayerId,
                        null,
                        null,
                        actionOptions
                    );
                }
            } else {
                // Do nothing
                // console.log(`layerId = ${clickedButton.dataset.layerId}, featureId = ${parseInt(clickedButton.dataset.featureId)}, stepBeforeClick = ${stepBeforeClick}, on ne fait rien`);
            }
        });

        element.parentNode.appendChild(button);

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
     * Translate a text of the Lizmap actions from its English text, and replace its {name} placeholders.
     *
     * The titles and messages of the actions come from the actions file and the database, in English:
     * they are given by the module in roadNetworkConfig.texts, by English text (keys action.* of the dictionary).
     * The text itself is returned if it is not found, for example a title changed in the actions file.
     * @param {string} text The English text
     * @param {object} params The values of the placeholders, by name
     * @returns {string} The translated text
     */
    function trText(text, params = {}) {
        return replacePlaceholders(ROAD_ACTION_TEXTS[text] ?? text, params);
    }

    /**
     * Translate the text and title of the merge buttons, given by their keys.
     */
    function translateMergeLinesButtons() {
        for (const step in ROAD_MERGE_LINES_BUTTONS) {
            ROAD_MERGE_LINES_BUTTONS[step].text = tr(ROAD_MERGE_LINES_BUTTONS[step].text);
            ROAD_MERGE_LINES_BUTTONS[step].title = tr(ROAD_MERGE_LINES_BUTTONS[step].title);
        }
    }

    /**
     * Translate the title and the confirm message of the Lizmap actions
     * defined in the project .qgs.action file.
     *
     * The actions configuration is changed in place,
     * so that Lizmap also displays the translated texts.
     */
    function translateActions() {
        if (typeof actionConfig === 'undefined' || !actionConfig) return;
        for (const i in actionConfig) {
            const action = actionConfig[i];
            if (action.title) {
                action.title = trText(action.title);
            }
            if (action.confirm) {
                action.confirm = trText(action.confirm);
            }
        }
    }

    /**
     * Translate the message returned by a Lizmap action
     * and displayed by Lizmap at the top of the map.
     *
     * The message is given by the "message" field of the first returned feature.
     * If the feature also has a "message_detail" field, for example the detail of an error,
     * the detail is not translated: the message is translated with a {detail} placeholder.
     * For example, the dictionary must contain the English text
     * "An error occurred while splitting the line: {detail}"
     * @param {object} evt The actionResultReceived event
     */
    function translateActionMessage(evt) {
        if (!evt || !evt.features || evt.features.length == 0) return;
        const properties = evt.features[0].getProperties();
        const message = properties.message ? properties.message.trim() : '';
        if (!message) return;

        // Get the message displayed by Lizmap
        const messageElement = document.getElementById('lizmap-action-message');
        if (!messageElement) return;

        // Translate the message
        let translated = '';
        const detail = properties.message_detail ? properties.message_detail.trim() : '';
        if (detail && message.endsWith(detail)) {
            const template = message.slice(0, -detail.length) + '{detail}';
            translated = trText(template, {detail: detail});
        } else {
            translated = trText(message);
        }
        if (translated == message) return;

        // Replace the displayed message by the translated one
        // We keep the same id so that Lizmap removes it when the action is reset
        messageElement.remove();
        lizMap.addMessage(translated, 'info', true).attr('id', 'lizmap-action-message');
    }

    /**
     * Wait for lizMap and mainLizmap objects to be available
     * @returns {Promise<boolean>} Resolved with true once the objects are available
     */
    function waitForObject() {
        return new Promise((resolve) => {
            const intervalId = setInterval(() => {
                if (lizMap && lizMap.mainLizmap && lizMap.mainLizmap.action) {
                    clearInterval(intervalId);
                    resolve(true);
                }
            }, 200); // Check every 200 milliseconds for availability of listed objects
        });
    }

    // Start when lizMap and mainLizmap are available
    waitForObject().then(() => {
        translateMergeLinesButtons();
        translateActions();
        init();
    });

    // Public API
    let obj = {
        data: {
            ROAD_EDITION_FORM_AUTO_GEOM
        },
    }

    return obj;

}();


/*
TODO

*/
