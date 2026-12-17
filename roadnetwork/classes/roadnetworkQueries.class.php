<?php

/**
 * SQL queries of the road network tools, run with the functions of the PostgreSQL schema road_graph
 * created by the QGIS plugin road network.
 *
 * The points are given in EPSG:4326, and the geometries are returned in EPSG:4326.
 * The projection of the road graph is read from the table road_graph.edges.
 *
 * @author    3liz
 * @copyright 2026 3liz
 *
 * @see      https://3liz.com
 *
 * @license    Mozilla Public License 2.0
 */
class roadnetworkQueries
{
    /** SQL expression of the projection of the road graph */
    protected const GRAPH_SRID = "Find_SRID('road_graph', 'edges', 'geom')";

    /** @var jDbConnection Connection to the database of the road graph */
    protected $cnx;

    /**
     * Create the object running the queries with a connection.
     *
     * @param jDbConnection $cnx Connection of the edges layer, or of the layer of the managed lines
     */
    public function __construct($cnx)
    {
        $this->cnx = $cnx;
    }

    /**
     * Get the references of a point: road, marker, abscissa, cumulative, offset and side.
     *
     * @param float  $longitude Longitude of the point
     * @param float  $latitude  Latitude of the point
     * @param string $roadCode  Road to use, or an empty string for the closest road
     *
     * @return array GeoJSON feature collection with the point, whose properties are null without road near it
     */
    public function getReferencesFromPoint($longitude, $latitude, $roadCode = '')
    {
        $sql = '
            WITH point AS (
                SELECT ST_Transform(
                    ST_SetSRID(ST_MakePoint($1::float8, $2::float8), 4326),
                    ' . self::GRAPH_SRID . "
                ) AS geom
            ),
            refs AS (
                SELECT p.geom, road_graph.get_reference_from_point(p.geom, nullif(trim($3::text), '')) AS refs
                FROM point AS p
            )
            SELECT
                refs->>'road_code' AS road_code,
                (refs->>'marker_code')::integer AS marker_code,
                (refs->>'abscissa')::real AS abscissa,
                (refs->>'cumulative')::real AS cumulative,
                (refs->>'offset')::real AS \"offset\",
                refs->>'side' AS side,
                geom
            FROM refs
        ";

        return $this->getFeatures($sql, array($longitude, $latitude, $roadCode));
    }

    /**
     * Get the point located at the given references.
     *
     * @param string $roadCode Road code
     * @param int    $marker   Marker code
     * @param float  $abscissa Abscissa from the marker
     * @param float  $offset   Offset from the road
     * @param string $side     Side of the road: left or right
     *
     * @return array GeoJSON feature collection with the point, whose geometry is null if it is not found
     */
    public function getPointFromReferences($roadCode, $marker, $abscissa, $offset, $side)
    {
        $sql = "
            WITH refs AS (
                SELECT road_graph.get_road_point_from_reference(
                    $1::text, $2::integer, $3::real, $4::real, $5::text
                ) AS refs
            )
            SELECT
                refs->>'road_code' AS road_code,
                (refs->>'marker_code')::integer AS marker_code,
                (refs->>'abscissa')::real AS abscissa,
                (refs->>'offset')::real AS \"offset\",
                refs->>'side' AS side,
                (refs->>'geom')::geometry AS geom
            FROM refs
        ";

        return $this->getFeatures($sql, array($roadCode, $marker, $abscissa, $offset, $side));
    }

    /**
     * Get the line following a road between two references.
     *
     * @param string $roadCode      Road code
     * @param int    $startMarker   Marker code of the start
     * @param float  $startAbscissa Abscissa of the start
     * @param int    $endMarker     Marker code of the end
     * @param float  $endAbscissa   Abscissa of the end
     * @param float  $offset        Offset from the road
     * @param string $side          Side of the road: left or right
     *
     * @return array GeoJSON feature collection with the line, whose geometry is null if it is not found
     */
    public function getLineFromReferences(
        $roadCode,
        $startMarker,
        $startAbscissa,
        $endMarker,
        $endAbscissa,
        $offset,
        $side
    ) {
        $sql = "
            WITH refs AS (
                SELECT road_graph.get_road_substring_from_references(
                    $1::text, $2::integer, $3::real, $4::integer, $5::real, $6::real, $7::text
                ) AS refs
            )
            SELECT
                refs->>'road_code' AS road_code,
                (refs->>'start_marker_code')::integer AS start_marker_code,
                (refs->>'start_marker_abscissa')::real AS start_abscissa,
                (refs->>'end_marker_code')::integer AS end_marker_code,
                (refs->>'end_marker_abscissa')::real AS end_abscissa,
                (refs->>'offset')::real AS \"offset\",
                refs->>'side' AS side,
                (refs->>'geom')::geometry AS geom
            FROM refs
        ";

        return $this->getFeatures(
            $sql,
            array($roadCode, $startMarker, $startAbscissa, $endMarker, $endAbscissa, $offset, $side)
        );
    }

    /**
     * Get the references of the start or the end of the edge, or of the road, located at the given references.
     *
     * @param string $roadCode Road code
     * @param int    $marker   Marker code
     * @param float  $abscissa Abscissa from the marker
     * @param string $tip      Wanted tip: start or end
     * @param string $type     Object having this tip: edge or road
     *
     * @return array GeoJSON feature collection with the point of the tip, empty if it is not found
     */
    public function getTipFromReferences($roadCode, $marker, $abscissa, $tip, $type)
    {
        // Only fixed texts are written in the query, never the given values
        if ($tip == 'start') {
            $prefix = 'start';
            $pointFunction = 'ST_StartPoint';
            $operator = '<=';
            // Closest start before the references for the edge, first start of the road
            $order = $type == 'edge' ? 'DESC' : 'ASC';
        } else {
            $prefix = 'end';
            $pointFunction = 'ST_EndPoint';
            $operator = '>=';
            // Closest end after the references for the edge, last end of the road
            $order = $type == 'edge' ? 'ASC' : 'DESC';
        }
        $sql = "
            SELECT
                e.{$prefix}_marker AS marker_code,
                e.{$prefix}_abscissa AS abscissa,
                {$pointFunction}(e.geom) AS geom
            FROM road_graph.edges AS e
            WHERE e.road_code = $1::text
            AND e.{$prefix}_marker::integer * 10000 + e.{$prefix}_abscissa
                {$operator} $2::integer * 10000 + $3::real
            ORDER BY e.{$prefix}_cumulative {$order}
            LIMIT 1
        ";

        return $this->getFeatures($sql, array($roadCode, $marker, $abscissa));
    }

    /**
     * Get the tables of the managed objects with a line geometry.
     *
     * @return array<string> The tables, written schema.table
     */
    public function getManagedLineTables()
    {
        $sql = "
            SELECT concat(schema_name, '.', table_name) AS name
            FROM road_graph.managed_objects
            WHERE lower(geometry_type) IN ('linestring', 'multilinestring')
        ";
        $tables = array();
        foreach ($this->run($sql, array()) as $record) {
            $tables[] = $record->name;
        }

        return $tables;
    }

    /**
     * Split a line of a managed object at a point: the line is modified, and another one is created.
     *
     * @param string $schema    Schema of the table
     * @param string $table     Name of the table
     * @param int    $featureId Id of the line
     * @param float  $longitude Longitude of the point
     * @param float  $latitude  Latitude of the point
     *
     * @return object The result of the function, with the properties status (success or error) and message
     */
    public function splitLine($schema, $table, $featureId, $longitude, $latitude)
    {
        $sql = '
            SELECT road_graph.split_table_linestring_feature_by_point(
                $1::text, $2::text, $3::integer,
                ST_Transform(
                    ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326),
                    ' . self::GRAPH_SRID . '
                )
            ) AS data
        ';

        return $this->getResult($sql, array($schema, $table, $featureId, $longitude, $latitude));
    }

    /**
     * Merge two lines of a managed object: the first one is modified, and the second one is deleted.
     *
     * @param string $schema     Schema of the table
     * @param string $table      Name of the table
     * @param int    $featureIdA Id of the line to keep
     * @param int    $featureIdB Id of the line to merge into the first one
     *
     * @return object The result of the function, with the properties status (success or error) and message
     */
    public function mergeLines($schema, $table, $featureIdA, $featureIdB)
    {
        $sql = '
            SELECT road_graph.merge_table_linestring_features(
                $1::text, $2::text, $3::integer, $4::integer
            ) AS data
        ';

        return $this->getResult($sql, array($schema, $table, $featureIdA, $featureIdB));
    }

    /**
     * Run a query returning a JSON object with the status of an operation.
     *
     * @param string $sql    The query, with the column data
     * @param array  $values The values of the query parameters
     *
     * @return object The JSON object
     *
     * @throws Exception If the query fails, or returns nothing
     */
    protected function getResult($sql, $values)
    {
        foreach ($this->run($sql, $values) as $record) {
            $result = json_decode((string) $record->data);
            if (is_object($result) && isset($result->status)) {
                return $result;
            }
        }

        throw new Exception('the function has not returned a status');
    }

    /**
     * Run a query and convert its rows into a GeoJSON feature collection, in EPSG:4326.
     *
     * @param string $sql    The query, with the geometry in the column geom
     * @param array  $values The values of the query parameters
     *
     * @return array The feature collection
     *
     * @throws Exception If the query fails
     */
    protected function getFeatures($sql, $values)
    {
        $sql = "
            SELECT json_build_object(
                'type', 'Feature',
                'geometry', ST_AsGeoJSON(ST_Transform(source.geom, 4326))::json,
                'properties', to_jsonb(source) - 'geom'
            ) AS feature
            FROM ({$sql}) AS source
        ";
        $features = array();
        foreach ($this->run($sql, $values) as $record) {
            $features[] = json_decode($record->feature);
        }

        return array('type' => 'FeatureCollection', 'features' => $features);
    }

    /**
     * Run a prepared query.
     *
     * @param string $sql    The query, with the parameters $1, $2 and so on
     * @param array  $values The values of the parameters
     *
     * @return jDbResultSet The result
     *
     * @throws Exception If the query fails
     */
    protected function run($sql, $values)
    {
        $result = $this->cnx->prepare($sql);
        $result->execute($values);
        if ($result->id() === false) {
            throw new Exception('the query has failed: ' . $this->cnx->errorCode());
        }

        return $result;
    }
}
