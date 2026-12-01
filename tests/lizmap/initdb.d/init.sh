#!/bin/bash

# The role lizmap is superuser in the test stack only: the test data of the plugin road network
# are a dump which disables the triggers of the tables (ALTER TABLE ... DISABLE TRIGGER ALL)
psql --username postgres --no-password <<-EOSQL
    CREATE ROLE lizmap WITH LOGIN SUPERUSER PASSWORD 'lizmap1234!';
    CREATE DATABASE lizmap WITH OWNER lizmap;
EOSQL

psql --username postgres --no-password -d lizmap <<-EOSQL
    CREATE EXTENSION IF NOT EXISTS postgis SCHEMA public;
EOSQL
