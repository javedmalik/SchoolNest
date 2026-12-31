BEGIN;
-- Same local-only migration gate as Phase 01C; never deploy to a production database.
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

CREATE TYPE schoolnest.school_status AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

CREATE TABLE schoolnest.schools (
  school_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_code varchar(48) NOT NULL CONSTRAINT schools_school_code_key UNIQUE,
  name varchar(200) NOT NULL,
  region varchar(100),
  timezone varchar(64) NOT NULL DEFAULT 'Asia/Kolkata',
  status schoolnest.school_status NOT NULL DEFAULT 'PENDING',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT schools_code_format CHECK (
    char_length(school_code) BETWEEN 3 AND 48
    AND school_code COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  CONSTRAINT schools_name_nonblank CHECK (name = btrim(name) AND name ~ '[^[:space:]]'),
  CONSTRAINT schools_region_nonblank CHECK (region IS NULL OR (region = btrim(region) AND region ~ '[^[:space:]]')),
  CONSTRAINT schools_timezone_nonblank CHECK (timezone = btrim(timezone) AND timezone ~ '[^[:space:]]'),
  CONSTRAINT schools_version_positive CHECK (version > 0),
  CONSTRAINT schools_timestamp_order CHECK (updated_at >= created_at)
);

-- Registry is intentionally inaccessible to the API runtime until the next
-- authorization/RLS gate. No tenant data or synthetic rows are seeded here.
REVOKE ALL ON TABLE schoolnest.schools FROM PUBLIC;
REVOKE ALL ON TYPE schoolnest.school_status FROM PUBLIC;
DO $grant$
DECLARE app_role text;
BEGIN
  app_role := CASE current_database()
    WHEN 'schoolnest_test' THEN 'schoolnest_test_app'
    WHEN 'schoolnest_dev' THEN 'schoolnest_dev_app'
  END;
  EXECUTE format('REVOKE ALL ON TABLE schoolnest.schools FROM %I', app_role);
  EXECUTE format('REVOKE ALL ON TYPE schoolnest.school_status FROM %I', app_role);
END
$grant$;
COMMIT;
