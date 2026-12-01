<?php

use Lizmap\App\LocalesLoader;
use Lizmap\Project\Project;

/**
 * Configuration of the road network tools for a Lizmap project, read from the QGIS project variables.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class roadnetworkConfig
{
    /** Project variable giving the id of the edges layer: the module is used only if it is set */
    public const EDGES_LAYER_VARIABLE = 'road_network_edges_layer_id';

    /** Editing capabilities allowed for the split and merge buttons */
    public const ALLOWED_RIGHTS = array('createFeature', 'modifyAttribute', 'modifyGeometry', 'deleteFeature');

    /**
     * Optional settings: key of the configuration given to the JavaScript => project variable and default value.
     * The default values are the ones of the constants of the script road_network.js.
     */
    public const OPTIONAL_SETTINGS = array(
        'roadsLayerName' => array('variable' => 'road_network_roads_layer_name', 'default' => 'roads'),
        'orderField' => array('variable' => 'road_network_roads_order_field', 'default' => 'road_order'),
        'minScale' => array('variable' => 'road_network_min_scale', 'default' => 50000),
        'zoomScale' => array('variable' => 'road_network_zoom_scale', 'default' => 2500),
        'splitRights' => array(
            'variable' => 'road_network_split_rights',
            'default' => array('createFeature', 'modifyGeometry'),
        ),
        'mergeRights' => array(
            'variable' => 'road_network_merge_rights',
            'default' => array('createFeature', 'modifyGeometry'),
        ),
    );

    /**
     * Lizmap actions used by the script on the edges layer: they must be in the actions file of the project.
     * The actions split_line_by_point and merge_selected_lines, on the layers of the managed objects, are optional.
     */
    public const REQUIRED_ACTIONS = array(
        'get_references_from_point',
        'get_road_point_from_reference',
        'get_road_substring_from_references',
        'get_edge_start_or_end_tip_from_references',
    );

    /**
     * Functions of the Lizmap actions which must exist in the database of the edges layer:
     * lizmap_get_data(json) is run by Lizmap for the actions, and uses query_to_geojson(text),
     * called without schema like in the example of the plugin documentation.
     */
    public const REQUIRED_FUNCTIONS = array(
        'public.lizmap_get_data(json)',
        'query_to_geojson(text)',
    );

    /** @var array<string, null|array> Configurations already read during the request, by project */
    protected static $configs = array();

    /**
     * Get the configuration of the road network tools for a project.
     *
     * The module is used only if the project variable road_network_edges_layer_id gives an existing layer.
     * An invalid optional variable is replaced by its default value, with a warning in the Lizmap admin log.
     * The configuration is read once per request: both listeners of the map page use it,
     * and the warnings are written only once.
     *
     * @param string $repository Repository key
     * @param string $project    Project key
     *
     * @return null|array The configuration given to the JavaScript, or null if the project does not use the module
     */
    public static function get($repository, $project)
    {
        $key = $repository . '~' . $project;
        if (!array_key_exists($key, self::$configs)) {
            self::$configs[$key] = self::read($repository, $project);
        }

        return self::$configs[$key];
    }

    /**
     * Read and check the configuration of the road network tools from the project variables.
     *
     * @param string $repository Repository key
     * @param string $project    Project key
     *
     * @return null|array The configuration given to the JavaScript, or null if the project does not use the module
     */
    protected static function read($repository, $project)
    {
        // Project and its variables
        $p = lizmap::getProject($repository . '~' . $project);
        if (!$p) {
            return null;
        }
        $variables = $p->getCustomProjectVariables();
        if (!$variables || !array_key_exists(self::EDGES_LAYER_VARIABLE, $variables)) {
            return null;
        }

        // Required edges layer
        $edgesLayerId = trim($variables[self::EDGES_LAYER_VARIABLE]);
        $edgesLayer = $edgesLayerId === '' ? null : $p->getLayer($edgesLayerId);
        if (!$edgesLayer) {
            self::warn(
                $repository,
                $project,
                'the layer "' . $edgesLayerId . '" of the variable ' . self::EDGES_LAYER_VARIABLE
                . ' does not exist, the road network tools are not loaded'
            );

            return null;
        }

        // Required Lizmap actions, in the actions file and in the database
        $error = self::checkActions($repository, $project, $edgesLayer);
        if ($error !== null) {
            self::warn($repository, $project, $error . ', the road network tools are not loaded');

            return null;
        }
        $config = array('edgesLayerId' => $edgesLayerId);

        // Optional settings: checked value, or default value
        foreach (self::OPTIONAL_SETTINGS as $key => $setting) {
            $config[$key] = $setting['default'];
            if (!array_key_exists($setting['variable'], $variables)) {
                continue;
            }
            $value = self::checkValue($key, $variables[$setting['variable']], $p);
            if ($value === null) {
                self::warn(
                    $repository,
                    $project,
                    'invalid value "' . $variables[$setting['variable']] . '" of the variable '
                    . $setting['variable'] . ', the default value is used'
                );

                continue;
            }
            $config[$key] = $value;
        }

        return $config;
    }

    /**
     * Check the value of an optional project variable.
     *
     * @param string  $key   Key of the setting, see OPTIONAL_SETTINGS
     * @param string  $value Value of the project variable
     * @param Project $p     The Lizmap project
     *
     * @return null|array|int|string The checked value, converted to the type of the setting, or null if invalid
     */
    public static function checkValue($key, $value, $p)
    {
        $value = trim((string) $value);

        switch ($key) {
            case 'roadsLayerName':
                // The roads layer must exist and be published in WFS, since the list of roads is read with WFS
                $layer = $p->findLayerByTypeName($value);
                if (!$layer || !in_array($layer->id, $p->getWfsLayerIds())) {
                    return null;
                }

                return $value;

            case 'orderField':
                // A field name: letters, digits and underscores
                return preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $value) ? $value : null;

            case 'minScale':
            case 'zoomScale':
                // Scale denominator: a positive integer
                return ctype_digit($value) && (int) $value > 0 ? (int) $value : null;

            case 'splitRights':
            case 'mergeRights':
                // Comma separated list of editing capabilities, at least one
                $rights = array_values(array_filter(array_map('trim', explode(',', $value))));
                if (!$rights || array_diff($rights, self::ALLOWED_RIGHTS)) {
                    return null;
                }

                return $rights;
        }

        return null;
    }

    /**
     * Check the Lizmap actions used by the script on the edges layer.
     *
     * The actions of REQUIRED_ACTIONS must be in the actions file of the project (.qgs.action), for the edges layer,
     * and the functions of REQUIRED_FUNCTIONS, run by Lizmap for these actions, must exist
     * in the PostgreSQL database of the edges layer.
     *
     * @param string          $repository Repository key
     * @param string          $project    Project key
     * @param qgisVectorLayer $edgesLayer The edges layer
     *
     * @return null|string The error, or null if the actions can be used
     */
    public static function checkActions($repository, $project, $edgesLayer)
    {
        // Actions file of the project, read by the action module of Lizmap
        jClasses::inc('action~actionConfig');
        $actionConfig = new actionConfig($repository, $project);
        if (!$actionConfig->getStatus()) {
            return 'no Lizmap actions file for the project';
        }
        $missing = array();
        foreach (self::REQUIRED_ACTIONS as $actionName) {
            if (!$actionConfig->getAction($actionName, $edgesLayer->getId())) {
                $missing[] = $actionName;
            }
        }
        if ($missing) {
            return 'the Lizmap actions ' . implode(', ', $missing) . ' are missing for the edges layer';
        }

        // Functions of the actions, in the database of the edges layer
        if ($edgesLayer->getProvider() != 'postgres') {
            return 'the edges layer is not a PostgreSQL layer';
        }

        try {
            // One query for all the functions: the name of each missing function
            $cnx = $edgesLayer->getDatasourceConnection();
            $values = array();
            foreach (self::REQUIRED_FUNCTIONS as $function) {
                $values[] = '(' . $cnx->quote($function) . ')';
            }
            $result = $cnx->query(
                'SELECT f.name FROM (VALUES ' . implode(', ', $values) . ') AS f(name)'
                . ' WHERE to_regprocedure(f.name) IS NULL'
            );
            $missing = array();
            foreach ($result as $record) {
                $missing[] = $record->name;
            }
        } catch (Exception $e) {
            return 'the database of the edges layer cannot be queried: ' . $e->getMessage();
        }
        if ($missing) {
            return 'missing functions in the database of the edges layer: ' . implode(', ', $missing);
        }

        return null;
    }

    /**
     * Get the texts of the script road_network.js in the language of the user.
     *
     * The texts are read from the locales file roadnetwork~dictionary, with the English texts
     * for the keys which are not translated. The texts of the Lizmap actions (keys action.*)
     * are given by their English text, since the script translates the titles and the messages
     * of the actions from the texts given by the actions file and the database.
     *
     * @return array Array with the items dict (key => text) and texts (English text => text)
     */
    public static function dictionary()
    {
        // English texts, then texts of the user language over them
        $english = self::readLocales('en_US');
        $texts = array_merge($english, self::readLocales(jLocale::getCurrentLocale()));

        // Texts of the actions, by their English text
        $dict = array();
        $actionTexts = array();
        foreach ($texts as $key => $text) {
            if (strpos($key, 'action.') === 0) {
                $actionTexts[$english[$key] ?? $text] = $text;
            } else {
                $dict[$key] = $text;
            }
        }

        return array('dict' => $dict, 'texts' => $actionTexts);
    }

    /**
     * Read all the texts of the locales file roadnetwork~dictionary for a language.
     *
     * @param string $locale The language, for example fr_FR
     *
     * @return array The texts by key, empty if the file cannot be read for this language
     */
    protected static function readLocales($locale)
    {
        try {
            return LocalesLoader::getLocalesFrom('roadnetwork~dictionary', $locale);
        } catch (Exception $e) {
            return array();
        }
    }

    /**
     * Write a warning about the configuration of a project in the Lizmap admin log.
     *
     * @param string $repository Repository key
     * @param string $project    Project key
     * @param string $message    The message
     */
    protected static function warn($repository, $project, $message)
    {
        jLog::log($repository . '/' . $project . ' : roadnetwork module - ' . $message, 'lizmapadmin');
    }
}
