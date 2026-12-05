-- What this file does: Reversibly rolls back Milestone 4A PostgreSQL 18 schema v7 tables and indexes (grex_site_memory, grex_audit_runs, grex_audit_schedules).
-- What happens if deleted: Automated ADR-024f rollback and schema reversibility verification for migration 007 will fail.

BEGIN;

DROP INDEX IF EXISTS idx_grex_site_memory_cat_key;
DROP INDEX IF EXISTS idx_grex_site_memory_cat;
DROP INDEX IF EXISTS idx_grex_audit_runs_schedule;
DROP INDEX IF EXISTS idx_grex_audit_runs_created;
DROP INDEX IF EXISTS idx_grex_audit_schedules_due;

DROP TABLE IF EXISTS grex_site_memory;
DROP TABLE IF EXISTS grex_audit_runs;
DROP TABLE IF EXISTS grex_audit_schedules;

COMMIT;
