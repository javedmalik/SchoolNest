BEGIN;
-- Guard against applying to any other database or privileged account.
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
CREATE TABLE schoolnest.database_foundation (
  id smallint PRIMARY KEY CONSTRAINT database_foundation_singleton CHECK (id = 1),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  installed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO schoolnest.database_foundation (id, schema_version) VALUES (1, 1);
REVOKE ALL ON schoolnest.database_foundation FROM PUBLIC;
DO $grant$
DECLARE app_role text;
BEGIN
  app_role := CASE current_database()
    WHEN 'schoolnest_test' THEN 'schoolnest_test_app'
    WHEN 'schoolnest_dev' THEN 'schoolnest_dev_app'
  END;
  EXECUTE format('REVOKE ALL ON schoolnest.database_foundation FROM %I', app_role);
  EXECUTE format('GRANT SELECT ON schoolnest.database_foundation TO %I', app_role);
  EXECUTE format('REVOKE ALL ON schoolnest._prisma_migrations FROM %I', app_role);
END
$grant$;
REVOKE ALL ON schoolnest._prisma_migrations FROM PUBLIC;
COMMIT;
