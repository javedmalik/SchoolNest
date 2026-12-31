BEGIN;
DO $guard$
BEGIN
  IF current_setting('server_version_num')::integer / 10000 <> 19
     OR NOT ((current_database() = 'schoolnest_test' AND current_user = 'schoolnest_test_migrator')
          OR (current_database() = 'schoolnest_dev' AND current_user = 'schoolnest_dev_migrator'))
     OR session_user <> current_user THEN
    RAISE EXCEPTION 'Unexpected database, role or server version';
  END IF;
END
$guard$;

-- An untrusted context value is NOT proof of tenant membership. The next
-- phase sets it only from authenticated authorization inside a transaction.
-- Missing, empty, whitespace or malformed context returns NULL, never a tenant.
CREATE FUNCTION schoolnest.current_school_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $fn$
  SELECT CASE
    WHEN value COLLATE "C" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN value::uuid ELSE NULL::uuid END
  FROM (SELECT current_setting('schoolnest.school_id', true) AS value) AS context_value
$fn$;

-- Deliberately synthetic-only, with random fictitious tenant IDs. These tables
-- stay empty outside rollback-only regression tests. Actual business tables
-- must additionally reference schoolnest.schools; these canaries must not
-- require committed school fixture records or open the platform registry.
CREATE TABLE schoolnest.tenant_rls_probes (
  school_id uuid NOT NULL,
  probe_id uuid NOT NULL,
  marker smallint NOT NULL DEFAULT 0,
  CONSTRAINT tenant_rls_probes_pkey PRIMARY KEY (school_id, probe_id),
  CONSTRAINT tenant_rls_probes_marker_check CHECK (marker BETWEEN 0 AND 9)
);
CREATE TABLE schoolnest.tenant_rls_probe_items (
  school_id uuid NOT NULL,
  item_id uuid NOT NULL,
  probe_id uuid NOT NULL,
  marker smallint NOT NULL DEFAULT 0,
  CONSTRAINT tenant_rls_probe_items_pkey PRIMARY KEY (school_id, item_id),
  CONSTRAINT tenant_rls_probe_items_marker_check CHECK (marker BETWEEN 0 AND 9),
  CONSTRAINT tenant_rls_probe_items_parent_fk FOREIGN KEY (school_id, probe_id)
    REFERENCES schoolnest.tenant_rls_probes (school_id, probe_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX tenant_rls_probe_items_parent_idx
  ON schoolnest.tenant_rls_probe_items (school_id, probe_id);

ALTER TABLE schoolnest.tenant_rls_probes ENABLE ROW LEVEL SECURITY;
ALTER TABLE schoolnest.tenant_rls_probes FORCE ROW LEVEL SECURITY;
ALTER TABLE schoolnest.tenant_rls_probe_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE schoolnest.tenant_rls_probe_items FORCE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION schoolnest.current_school_id() FROM PUBLIC;
REVOKE ALL ON TABLE schoolnest.tenant_rls_probes, schoolnest.tenant_rls_probe_items FROM PUBLIC;

DO $policy$
DECLARE app_role text;
BEGIN
  app_role := CASE current_database()
    WHEN 'schoolnest_test' THEN 'schoolnest_test_app'
    WHEN 'schoolnest_dev' THEN 'schoolnest_dev_app'
  END;
  EXECUTE format('REVOKE ALL ON FUNCTION schoolnest.current_school_id() FROM %I', app_role);
  EXECUTE format('REVOKE ALL ON TABLE schoolnest.tenant_rls_probes, schoolnest.tenant_rls_probe_items FROM %I', app_role);
  -- Role-specific policies; no owner policy. FORCE makes owner subject to default deny.
  EXECUTE format('CREATE POLICY tenant_scope ON schoolnest.tenant_rls_probes FOR ALL TO %I USING (school_id = (SELECT schoolnest.current_school_id())) WITH CHECK (school_id = (SELECT schoolnest.current_school_id()))', app_role);
  EXECUTE format('CREATE POLICY tenant_scope ON schoolnest.tenant_rls_probe_items FOR ALL TO %I USING (school_id = (SELECT schoolnest.current_school_id())) WITH CHECK (school_id = (SELECT schoolnest.current_school_id()))', app_role);
  -- Test app can exercise real RLS under its login; dev app gets NO access until a
  -- separately approved context/authorization milestone. No TRUNCATE or MAINTAIN.
  IF current_database() = 'schoolnest_test' THEN
    EXECUTE format('GRANT EXECUTE ON FUNCTION schoolnest.current_school_id() TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE schoolnest.tenant_rls_probes, schoolnest.tenant_rls_probe_items TO %I', app_role);
  END IF;
END
$policy$;
COMMIT;
