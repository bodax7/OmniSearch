#!/bin/bash
set -e
cd "$(dirname "$0")"
P="psql -h /tmp/pg3 -p 5433 -U postgres -q -v ON_ERROR_STOP=1"
$P -c "drop database if exists omni" -c "create database omni"
$P -d omni -f supabase_stub.sql >/dev/null
$P -d omni -f ../supabase/migrations/001_init.sql >/dev/null
$P -d omni -f ../supabase/migrations/001_init.sql >/dev/null   # runs twice without error
$P -d omni -f db_tests.sql
