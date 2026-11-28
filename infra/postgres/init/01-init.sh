#!/usr/bin/env bash
# Runs once, on the very first start of an empty data volume.
# Creates two databases and four least-privilege roles:
#   hometech  (owner: app)      – app tables, kb vectors, chat memory
#   n8n       (owner: n8n)      – n8n's own internal database
#   n8n_rw    – what n8n workflows use to read/write HomeTech tables (grants set after migrations)
#   assistant_ro – read-only role for the manager assistant SQL tool
set -euo pipefail

: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is required}"
: "${N8N_DB_PASSWORD:?N8N_DB_PASSWORD is required}"
: "${N8N_RW_PASSWORD:?N8N_RW_PASSWORD is required}"
: "${ASSISTANT_RO_PASSWORD:?ASSISTANT_RO_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v app_pw="$APP_DB_PASSWORD" -v n8n_pw="$N8N_DB_PASSWORD" \
  -v rw_pw="$N8N_RW_PASSWORD" -v ro_pw="$ASSISTANT_RO_PASSWORD" <<'SQL'
CREATE ROLE app          LOGIN PASSWORD :'app_pw';
CREATE ROLE n8n          LOGIN PASSWORD :'n8n_pw';
CREATE ROLE n8n_rw       LOGIN PASSWORD :'rw_pw';
CREATE ROLE assistant_ro LOGIN PASSWORD :'ro_pw';

CREATE DATABASE hometech OWNER app;
CREATE DATABASE n8n      OWNER n8n;

REVOKE ALL ON DATABASE hometech FROM PUBLIC;
REVOKE ALL ON DATABASE n8n      FROM PUBLIC;
GRANT CONNECT ON DATABASE hometech TO app, n8n_rw, assistant_ro;
GRANT CONNECT ON DATABASE n8n      TO n8n;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname hometech <<'SQL'
-- pgvector needs a superuser to install; the app role only uses it.
CREATE EXTENSION IF NOT EXISTS vector;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO app;
GRANT USAGE ON SCHEMA public TO n8n_rw, assistant_ro;
-- assistant_ro can never write, even by accident
ALTER ROLE assistant_ro SET default_transaction_read_only = on;
ALTER ROLE assistant_ro SET statement_timeout = '5s';
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname n8n <<'SQL'
GRANT ALL ON SCHEMA public TO n8n;
SQL

echo "hometech init: databases and roles created"
