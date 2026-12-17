<?php

use Lizmap\Project\Project;
use Lizmap\Project\UnknownLizmapProjectException;

/**
 * Web service of the road network tools, called by the script road_network.js.
 *
 * All the methods need the parameters repository and project, and the right roadnetwork.use.
 * The methods about references return a GeoJSON feature collection in EPSG:4326,
 * the methods split and merge return the status of the operation: see roadnetworkQueries.
 * An error is returned with an HTTP status of 400 and more, and the JSON {"error": "message"}.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class serviceCtrl extends jController
{
    /** HTTP status of the errors, with their text */
    protected const HTTP_STATUS = array(
        400 => 'Bad Request',
        403 => 'Forbidden',
        404 => 'Not Found',
        405 => 'Method Not Allowed',
        500 => 'Internal Server Error',
    );

    /**
     * Get the references of a point.
     *
     * @urlparam string $wkt       The point, in WKT and EPSG:4326
     * @urlparam string $road_code Optional road to use, by default the closest one
     *
     * @return jResponseJson The point with its references
     */
    public function references()
    {
        return $this->respond(function () {
            list($longitude, $latitude) = $this->pointParameter('wkt');
            $roadCode = $this->textParameter('road_code', '');

            return $this->graphQueries()->getReferencesFromPoint($longitude, $latitude, $roadCode);
        });
    }

    /**
     * Get the point located at the given references.
     *
     * @urlparam string $road_code   Road code
     * @urlparam int    $marker_code Marker code
     * @urlparam float  $abscissa    Abscissa from the marker
     * @urlparam float  $offset      Optional offset, 0 by default
     * @urlparam string $side        Optional side: left (default) or right
     *
     * @return jResponseJson The point with its references
     */
    public function point()
    {
        return $this->respond(function () {
            $roadCode = $this->textParameter('road_code');
            $marker = $this->integerParameter('marker_code');
            $abscissa = $this->numberParameter('abscissa');
            $offset = $this->numberParameter('offset', 0);
            $side = $this->choiceParameter('side', array('left', 'right'), 'left');

            return $this->graphQueries()->getPointFromReferences($roadCode, $marker, $abscissa, $offset, $side);
        });
    }

    /**
     * Get the line following a road between two references.
     *
     * @urlparam string $road_code         Road code
     * @urlparam int    $start_marker_code Marker code of the start
     * @urlparam float  $start_abscissa    Abscissa of the start
     * @urlparam int    $end_marker_code   Marker code of the end
     * @urlparam float  $end_abscissa      Abscissa of the end
     * @urlparam float  $offset            Optional offset, 0 by default
     * @urlparam string $side              Optional side: left (default) or right
     *
     * @return jResponseJson The line with its references
     */
    public function line()
    {
        return $this->respond(function () {
            $roadCode = $this->textParameter('road_code');
            $startMarker = $this->integerParameter('start_marker_code');
            $startAbscissa = $this->numberParameter('start_abscissa');
            $endMarker = $this->integerParameter('end_marker_code');
            $endAbscissa = $this->numberParameter('end_abscissa');
            $offset = $this->numberParameter('offset', 0);
            $side = $this->choiceParameter('side', array('left', 'right'), 'left');

            return $this->graphQueries()->getLineFromReferences(
                $roadCode,
                $startMarker,
                $startAbscissa,
                $endMarker,
                $endAbscissa,
                $offset,
                $side
            );
        });
    }

    /**
     * Get the start or the end of the edge, or of the road, located at the given references.
     *
     * @urlparam string $road_code   Road code
     * @urlparam int    $marker_code Marker code
     * @urlparam float  $abscissa    Abscissa from the marker
     * @urlparam string $tip         start or end
     * @urlparam string $type        edge or road
     *
     * @return jResponseJson The point of the tip with its marker code and abscissa
     */
    public function tip()
    {
        return $this->respond(function () {
            $roadCode = $this->textParameter('road_code');
            $marker = $this->integerParameter('marker_code');
            $abscissa = $this->numberParameter('abscissa');
            $tip = $this->choiceParameter('tip', array('start', 'end'));
            $type = $this->choiceParameter('type', array('edge', 'road'));

            return $this->graphQueries()->getTipFromReferences($roadCode, $marker, $abscissa, $tip, $type);
        });
    }

    /**
     * Split a line of a managed object at a point. Only with the HTTP method POST.
     *
     * @urlparam string $layer_id   QGIS id of the layer
     * @urlparam int    $feature_id Id of the line
     * @urlparam string $wkt        The point, in WKT and EPSG:4326
     *
     * @return jResponseJson The status of the operation (success or error), and the message of the database
     */
    public function split()
    {
        return $this->respond(function () {
            $this->checkPost();
            $featureId = $this->integerParameter('feature_id');
            list($longitude, $latitude) = $this->pointParameter('wkt');
            $layer = $this->editableLayer('splitRights', array($featureId));
            $source = $layer->getDatasourceParameters();

            return $this->layerQueries($layer)->splitLine(
                $source->schema,
                $source->tablename,
                $featureId,
                $longitude,
                $latitude
            );
        });
    }

    /**
     * Merge two lines of a managed object. Only with the HTTP method POST.
     *
     * @urlparam string $layer_id     QGIS id of the layer
     * @urlparam int    $feature_id_a Id of the line to keep
     * @urlparam int    $feature_id_b Id of the line merged into the first one, then deleted
     *
     * @return jResponseJson The status of the operation (success or error), and the message of the database
     */
    public function merge()
    {
        return $this->respond(function () {
            $this->checkPost();
            $featureIdA = $this->integerParameter('feature_id_a');
            $featureIdB = $this->integerParameter('feature_id_b');
            $layer = $this->editableLayer('mergeRights', array($featureIdA, $featureIdB));
            $source = $layer->getDatasourceParameters();

            return $this->layerQueries($layer)->mergeLines(
                $source->schema,
                $source->tablename,
                $featureIdA,
                $featureIdB
            );
        });
    }

    /**
     * Check the right to use the tools, run a function, and return its result in JSON.
     *
     * The errors for the user are given by roadnetworkException. The details of the other errors,
     * like the ones of the database, are only written in the Lizmap admin log.
     *
     * @param callable $function Function returning the data of the response
     *
     * @return jResponseJson The data, or the error
     */
    protected function respond($function)
    {
        /** @var jResponseJson $response */
        $response = $this->getResponse('json');

        try {
            if (!jAcl2::check('roadnetwork.use')) {
                throw new roadnetworkException('forbidden', 403);
            }
            $response->data = $function();
        } catch (roadnetworkException $e) {
            $response->setHttpStatus($e->getCode(), self::HTTP_STATUS[$e->getCode()]);
            $response->data = array('error' => $e->getMessage());
        } catch (Exception $e) {
            roadnetworkConfig::warn(
                (string) $this->param('repository'),
                (string) $this->param('project'),
                'error of the web service: ' . $e->getMessage()
            );
            $response->setHttpStatus(500, self::HTTP_STATUS[500]);
            $response->data = array('error' => jLocale::get('roadnetwork~dictionary.error.server'));
        }

        return $response;
    }

    /**
     * Get the project of the request, if the user can see it.
     *
     * @return Project The project
     *
     * @throws roadnetworkException If the project does not exist, or is not visible for the user
     */
    protected function getProject()
    {
        $key = $this->textParameter('repository') . '~' . $this->textParameter('project');

        try {
            $project = lizmap::getProject($key);
        } catch (UnknownLizmapProjectException $e) {
            $project = null;
        }
        if (!$project) {
            throw new roadnetworkException('project', 404);
        }
        if (!$project->checkAcl()) {
            throw new roadnetworkException('forbidden', 403);
        }

        return $project;
    }

    /**
     * Get the queries run on the database of the edges layer of the project.
     *
     * @return roadnetworkQueries The queries
     *
     * @throws roadnetworkException If the project does not use the module
     */
    protected function graphQueries()
    {
        $edgesLayer = roadnetworkConfig::getEdgesLayer($this->getProject());
        if (!$edgesLayer) {
            throw new roadnetworkException('project', 404);
        }

        return $this->layerQueries($edgesLayer);
    }

    /**
     * Get the queries run on the database of a layer.
     *
     * @param qgisVectorLayer $layer The layer
     *
     * @return roadnetworkQueries The queries
     *
     * @throws Exception If the layer is not a PostgreSQL layer
     */
    protected function layerQueries($layer)
    {
        if ($layer->getProvider() != 'postgres') {
            throw new Exception('the layer ' . $layer->getName() . ' is not a PostgreSQL layer');
        }

        return new roadnetworkQueries($layer->getDatasourceConnection());
    }

    /**
     * Get the layer of the parameter layer_id, if the user can split or merge its lines.
     *
     * The layer must be one of the lines of the managed objects, the user must have the editing capabilities
     * of the project variable, and the lines must not be excluded by the filters of the layer for this user.
     *
     * @param string     $setting    Setting of the needed capabilities: splitRights or mergeRights
     * @param array<int> $featureIds Ids of the modified lines
     *
     * @return qgisVectorLayer The layer
     *
     * @throws roadnetworkException If the user is not allowed to modify these lines
     */
    protected function editableLayer($setting, $featureIds)
    {
        $project = $this->getProject();
        $layerId = $this->textParameter('layer_id');

        // Project using the module, and layer of the lines of the managed objects
        if (!roadnetworkConfig::getEdgesLayer($project)) {
            throw new roadnetworkException('project', 404);
        }
        $layer = $project->getLayer($layerId);
        if (!$layer || !$project->findEditionLayerByLayerId($layerId)) {
            throw new roadnetworkException('forbidden', 403);
        }
        $source = $layer->getDatasourceParameters();
        $tables = $this->layerQueries($layer)->getManagedLineTables();
        if (!in_array($source->schema . '.' . $source->tablename, $tables)) {
            throw new roadnetworkException('forbidden', 403);
        }

        // Editing capabilities of the layer
        $capabilities = $layer->getRealEditionCapabilities();
        foreach (roadnetworkConfig::getRights($project, $setting) as $right) {
            if (!isset($capabilities->{$right}) || $capabilities->{$right} != 'True') {
                throw new roadnetworkException('forbidden', 403);
            }
        }

        // Filters by user or by polygon: each line must be editable, by its primary key
        $keys = $layer->getDbFieldsInfo()->primaryKeys;
        if (count($keys) != 1) {
            throw new roadnetworkException('forbidden', 403);
        }
        foreach ($featureIds as $featureId) {
            $feature = (object) array('properties' => (object) array($keys[0] => $featureId));
            if (!$this->isAllowedByFilters($layer, $keys[0], $featureId) || !$layer->isFeatureEditable($feature)) {
                throw new roadnetworkException('forbidden', 403);
            }
        }

        return $layer;
    }

    /**
     * Check that a line is not excluded by the filters of the layer for the user.
     *
     * The method isFeatureEditable of Lizmap is not enough: it is made for a feature already read with the filters,
     * and accepts a feature that QGIS Server does not return. Here, the line must be returned and accepted.
     *
     * @param qgisVectorLayer $layer     The layer
     * @param string          $key       Field of the primary key
     * @param int             $featureId Id of the line
     *
     * @return bool True if the layer has no filter for this user, or if the line is accepted by the filters
     */
    protected function isAllowedByFilters($layer, $key, $featureId)
    {
        // Expression of the filters by user and by polygon, for the editing
        $expression = qgisExpressionUtils::getExpressionByUser($layer, true);
        if ($expression === '') {
            return true;
        }

        // Evaluated by QGIS Server, which does not return the excluded lines
        $results = qgisExpressionUtils::virtualFields(
            $layer,
            array('allowed' => $expression),
            '"' . $key . '" = ' . (int) $featureId
        );

        return is_array($results)
            && count($results) == 1
            && isset($results[0]->properties->allowed)
            && (int) $results[0]->properties->allowed === 1;
    }

    /**
     * Check that the HTTP method is POST, for the operations changing the data.
     *
     * @throws roadnetworkException If it is another method
     */
    protected function checkPost()
    {
        if ($_SERVER['REQUEST_METHOD'] != 'POST') {
            throw new roadnetworkException('method', 405);
        }
    }

    /**
     * Get a text parameter, without the spaces around it.
     *
     * @param string      $name    Name of the parameter
     * @param null|string $default Value of a missing or empty parameter, null if it is required
     *
     * @return string The value
     *
     * @throws roadnetworkException If the parameter is required and missing, or is not a text
     */
    protected function textParameter($name, $default = null)
    {
        $value = $this->param($name);
        if ($value !== null && !is_scalar($value)) {
            throw new roadnetworkException('parameter', 400, array($name));
        }
        $value = trim((string) $value);
        if ($value !== '') {
            return $value;
        }
        if ($default === null) {
            throw new roadnetworkException('parameter', 400, array($name));
        }

        return $default;
    }

    /**
     * Get a number parameter.
     *
     * @param string         $name    Name of the parameter
     * @param null|float|int $default Value of a missing or empty parameter, null if it is required
     *
     * @return float The value
     *
     * @throws roadnetworkException If the parameter is required and missing, or is not a number
     */
    protected function numberParameter($name, $default = null)
    {
        $value = $this->textParameter($name, $default === null ? null : (string) $default);
        if (!is_numeric($value) || !is_finite((float) $value)) {
            throw new roadnetworkException('parameter', 400, array($name));
        }

        return (float) $value;
    }

    /**
     * Get a required integer parameter: a positive PostgreSQL integer, or zero.
     *
     * @param string $name Name of the parameter
     *
     * @return int The value
     *
     * @throws roadnetworkException If the parameter is missing, or is not an integer
     */
    protected function integerParameter($name)
    {
        $value = $this->numberParameter($name);
        if ($value != floor($value) || $value < 0 || $value > 2147483647) {
            throw new roadnetworkException('parameter', 400, array($name));
        }

        return (int) $value;
    }

    /**
     * Get a parameter with a list of allowed values.
     *
     * @param string        $name    Name of the parameter
     * @param array<string> $choices Allowed values
     * @param null|string   $default Value of a missing or empty parameter, null if it is required
     *
     * @return string The value
     *
     * @throws roadnetworkException If the value is not allowed
     */
    protected function choiceParameter($name, $choices, $default = null)
    {
        $value = $this->textParameter($name, $default);
        if (!in_array($value, $choices, true)) {
            throw new roadnetworkException('parameter', 400, array($name));
        }

        return $value;
    }

    /**
     * Get the coordinates of a required point parameter, in WKT and EPSG:4326.
     *
     * @param string $name Name of the parameter
     *
     * @return array<float> The longitude and the latitude
     *
     * @throws roadnetworkException If the value is not the WKT of a point, or is outside the world
     */
    protected function pointParameter($name)
    {
        $number = '([-+]?[0-9]*\.?[0-9]+(?:[eE][-+]?[0-9]+)?)';
        $value = $this->textParameter($name);
        if (!preg_match('/^POINT\s*\(\s*' . $number . '\s+' . $number . '\s*\)$/i', $value, $matches)) {
            throw new roadnetworkException('parameter', 400, array($name));
        }
        $longitude = (float) $matches[1];
        $latitude = (float) $matches[2];
        if (abs($longitude) > 180 || abs($latitude) > 90) {
            throw new roadnetworkException('parameter', 400, array($name));
        }

        return array($longitude, $latitude);
    }
}
