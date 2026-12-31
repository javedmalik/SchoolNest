BEGIN;
-- Local-only, append-only migration. Never deploy to a production database.
DO $guard$
BEGIN
  IF current_setting('server_version_num')::integer / 10000 <> 19
     OR NOT ((current_database() = 'schoolnest_test' AND current_user = 'schoolnest_test_migrator')
          OR (current_database() = 'schoolnest_dev' AND current_user = 'schoolnest_dev_migrator'))
     OR session_user <> current_user
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user
                AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
     OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'schoolnest'
                    AND nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION 'Unexpected database, role or server version';
  END IF;
END
$guard$;

CREATE TYPE schoolnest.user_status AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE schoolnest.login_identity_kind AS ENUM ('EMAIL', 'PHONE');
CREATE TYPE schoolnest.membership_status AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- Global authorization control plane (not school-owned domain data).
-- No password, OTP, provider secret, roles, session or default admin.
CREATE TABLE schoolnest.users (
  user_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name varchar(200) NOT NULL,
  status schoolnest.user_status NOT NULL DEFAULT 'PENDING',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT users_name_nonblank CHECK (display_name = btrim(display_name) AND display_name ~ '[^[:space:]]'),
  CONSTRAINT users_version_positive CHECK (version > 0),
  CONSTRAINT users_timestamp_order CHECK (updated_at >= created_at)
);

-- Canonical local contact identifier; ownership is not assumed from its value.
-- A shared family number identifies the account, not each student record.
-- Unique even while pending/archived; account recovery and identifier release
-- require a later security decision. No automatic linking or verification.
CREATE TABLE schoolnest.login_identities (
  identity_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind schoolnest.login_identity_kind NOT NULL,
  normalized_value varchar(254) COLLATE "C" NOT NULL,
  verified_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT login_identities_user_fk FOREIGN KEY (user_id)
    REFERENCES schoolnest.users (user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT login_identities_kind_value_key UNIQUE (kind, normalized_value),
  CONSTRAINT login_identities_user_kind_key UNIQUE (user_id, kind),
  CONSTRAINT login_identities_value_format CHECK (
    (kind = 'PHONE' AND normalized_value ~ '^\+[1-9][0-9]{1,14}$'
      AND normalized_value !~ '[^+0-9]')
    OR (kind = 'EMAIL' AND normalized_value = lower(normalized_value)
      AND normalized_value ~ '^[a-z0-9][a-z0-9.!#$%&''*+/=?^_`{|}~-]{0,63}@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
      AND normalized_value !~ '\.\.' AND normalized_value !~ '\.@'
      AND normalized_value !~ '[[:space:]]')
  ),
  CONSTRAINT login_identities_timestamp_order CHECK (
    updated_at >= created_at AND (verified_at IS NULL OR verified_at BETWEEN created_at AND updated_at)
  )
);

-- Membership is a relationship, not a permission or role. Multiple schools
-- per global user are supported. Roles will reference this composite key.
CREATE TABLE schoolnest.school_memberships (
  school_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status schoolnest.membership_status NOT NULL DEFAULT 'PENDING',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT school_memberships_pkey PRIMARY KEY (school_id, user_id),
  CONSTRAINT school_memberships_school_fk FOREIGN KEY (school_id)
    REFERENCES schoolnest.schools (school_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT school_memberships_user_fk FOREIGN KEY (user_id)
    REFERENCES schoolnest.users (user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT school_memberships_version_positive CHECK (version > 0),
  CONSTRAINT school_memberships_timestamp_order CHECK (updated_at >= created_at)
);
-- School-first primary key supports future tenant-scoped role assignments.
-- User-first index supports listing memberships after global authentication.
CREATE INDEX school_memberships_user_school_idx ON schoolnest.school_memberships (user_id, school_id);

-- Closed control plane: only the existing migration owner has access.
-- Authentication must precede tenant resolution in a reviewed later phase.
-- No runtime policies or grants in test OR dev; no security-definer functions.
REVOKE ALL ON TABLE schoolnest.users, schoolnest.login_identities, schoolnest.school_memberships FROM PUBLIC;
REVOKE ALL ON TYPE schoolnest.user_status, schoolnest.login_identity_kind, schoolnest.membership_status FROM PUBLIC;
DO $deny$
DECLARE app_role text;
BEGIN
  app_role := CASE current_database()
    WHEN 'schoolnest_test' THEN 'schoolnest_test_app'
    WHEN 'schoolnest_dev' THEN 'schoolnest_dev_app'
  END;
  EXECUTE format('REVOKE ALL ON TABLE schoolnest.users, schoolnest.login_identities, schoolnest.school_memberships FROM %I', app_role);
  EXECUTE format('REVOKE ALL ON TYPE schoolnest.user_status, schoolnest.login_identity_kind, schoolnest.membership_status FROM %I', app_role);
END
$deny$;
COMMIT;
