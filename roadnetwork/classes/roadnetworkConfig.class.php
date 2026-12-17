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

    /** Functions of the schema road_graph used by the queries about references, see roadnetworkQueries */
    public const REQUIRED_FUNCTIONS = array(
        'get_reference_from_point',
        'get_road_point_from_reference',
        'get_road_substring_from_references',
    );

    /** Methods of the controller service called by the script road_network.js */
    public const SERVICE_METHODS = array('references', 'point', 'line', 'tip', 'split', 'merge');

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

        // Required functions, in the database of the edges layer
        $error = self::checkDatabase($edgesLayer);
        if ($error !== null) {
            self::warn($repository, $project, $error . ', the road network tools are not loaded');

            return null;
        }
        $config = array(
            'edgesLayerId' => $edgesLayerId,
            'lineLayerIds' => self::getLineLayerIds($p, $edgesLayer),
            'urls' => self::getServiceUrls($repository, $project),
        );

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
     * Get the edges layer of a project, given by the project variable road_network_edges_layer_id.
     *
     * @param Project $p The Lizmap project
     *
     * @return null|qgisVectorLayer The layer, or null if the project does not use the module
     */
    public static function getEdgesLayer($p)
    {
        $variables = $p->getCustomProjectVariables() ?: array();
        $edgesLayerId = trim($variables[self::EDGES_LAYER_VARIABLE] ?? '');

        return $edgesLayerId === '' ? null : $p->getLayer($edgesLayerId);
    }

    /**
     * Get the editing capabilities needed to split or merge the lines of a layer.
     *
     * @param Project $p   The Lizmap project
     * @param string  $key Key of the setting: splitRights or mergeRights
     *
     * @return array<string> The capabilities of the project variable, or the default ones if it is missing or invalid
     */
    public static function getRights($p, $key)
    {
        $setting = self::OPTIONAL_SETTINGS[$key];
        $variables = $p->getCustomProjectVariables() ?: array();

        return self::checkValue($key, $variables[$setting['variable']] ?? '', $p) ?? $setting['default'];
    }

    /**
     * Get the layers whose lines can be split and merged: the editable line layers of the managed objects.
     *
     * The tables of the managed objects are those of the table road_graph.managed_objects.
     * The editing rights of the user are checked by the script to display the buttons,
     * and by the controller service before changing the data.
     *
     * @param Project         $p          The Lizmap project
     * @param qgisVectorLayer $edgesLayer The edges layer
     *
     * @return array<string> The QGIS ids of the layers
     */
    protected static function getLineLayerIds($p, $edgesLayer)
    {
        // No query for the projects without any layer to edit
        if (!$p->hasEditionLayersForCurrentUser()) {
            return array();
        }

        try {
            $queries = new roadnetworkQueries($edgesLayer->getDatasourceConnection());
            $tables = $queries->getManagedLineTables();
        } catch (Exception $e) {
            self::warn(
                $p->getRepositoryKey(),
                $p->getKey(),
                'the managed objects cannot be read, the lines cannot be split or merged: ' . $e->getMessage()
            );

            return array();
        }

        // Layers of these tables, among the layers the user can edit
        $layerIds = array();
        foreach ($p->getEditionLayersForCurrentUser() as $editionLayer) {
            $layer = $p->getLayer($editionLayer->layerId);
            if (!$layer || $layer->getProvider() != 'postgres') {
                continue;
            }
            $source = $layer->getDatasourceParameters();
            if (in_array($source->schema . '.' . $source->tablename, $tables)) {
                $layerIds[] = $editionLayer->layerId;
            }
        }

        return $layerIds;
    }

    /**
     * Get the URLs of the web service of the module for a project.
     *
     * @param string $repository Repository key
     * @param string $project    Project key
     *
     * @return array<string, string> The URLs, by method of the controller service
     */
    protected static function getServiceUrls($repository, $project)
    {
        $urls = array();
        foreach (self::SERVICE_METHODS as $method) {
            $urls[$method] = jUrl::get(
                'roadnetwork~service:' . $method,
                array('repository' => $repository, 'project' => $project)
            );
        }

        return $urls;
    }

    /**
     * Check that the functions of REQUIRED_FUNCTIONS exist in the PostgreSQL database of the edges layer.
     *
     * @param qgisVectorLayer $edgesLayer The edges layer
     *
     * @return null|string The error, or null if the queries of the module can be run
     */
    protected static function checkDatabase($edgesLayer)
    {
        if ($edgesLayer->getProvider() != 'postgres') {
            return 'the edges layer is not a PostgreSQL layer';
        }

        try {
            // Functions of the schema road_graph, searched by name: their arguments depend on the plugin version
            $result = $edgesLayer->getDatasourceConnection()->query(
                'SELECT DISTINCT p.proname AS name FROM pg_proc AS p'
                . ' JOIN pg_namespace AS n ON n.oid = p.pronamespace'
                . " WHERE n.nspname = 'road_graph'"
            );
            $functions = array();
            foreach ($result as $record) {
                $functions[] = $record->name;
            }
        } catch (Exception $e) {
            return 'the database of the edges layer cannot be queried: ' . $e->getMessage();
        }
        $missing = array_diff(self::REQUIRED_FUNCTIONS, $functions);
        if ($missing) {
            return 'missing functions in the schema road_graph of the database of the edges layer: '
                . implode(', ', $missing);
        }

        return null;
    }

    /**
     * Get the texts of the script road_network.js in the language of the user.
     *
     * The texts are read from the locales file roadnetwork~dictionary, with the English texts
     * for the keys which are not translated.
     *
     * @return array<string, string> The texts, by key
     */
    public static function dictionary()
    {
        return array_merge(self::readLocales('en_US'), self::readLocales(jLocale::getCurrentLocale()));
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
    public static function warn($repository, $project, $message)
    {
        jLog::log($repository . '/' . $project . ' : roadnetwork module - ' . $message, 'lizmapadmin');
    }
}
