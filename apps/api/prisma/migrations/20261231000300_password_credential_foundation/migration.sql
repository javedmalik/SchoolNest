BEGIN;
-- Local-only additive credential foundation. No authentication runtime grants.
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

-- One global credential per user. OTP-only accounts do not need a row.
-- PHC syntax check for the initially approved Argon2id profile. Syntax is
-- not proof that a digest was actually computed from a password. The service
-- must generate/verify hashes using a reviewed library; benchmark and review
-- a subsequent additive constraint migration before another profile is used.
CREATE TABLE schoolnest.password_credentials (
  user_id uuid PRIMARY KEY,
  password_hash text COLLATE "C" NOT NULL,
  password_changed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  must_change_password boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT password_credentials_user_fk FOREIGN KEY (user_id)
    REFERENCES schoolnest.users (user_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT password_credentials_hash_profile CHECK (
    octet_length(password_hash) = 97
    AND password_hash ~ '^[$]argon2id[$]v=19[$]m=65536,t=3,p=1[$][A-Za-z0-9+/]{21}[AQgw][$][A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]$'
  ),
  CONSTRAINT password_credentials_version_positive CHECK (version > 0),
  CONSTRAINT password_credentials_timestamp_order CHECK (
    created_at <= password_changed_at AND password_changed_at <= updated_at
  )
);

-- Global authorization control plane, closed in both environments. No
-- credentials seeded; no grant, role, view, function, or app policy added.
REVOKE ALL ON TABLE schoolnest.password_credentials FROM PUBLIC;
DO $deny$
DECLARE app_role text;
BEGIN
  app_role := CASE current_database()
    WHEN 'schoolnest_test' THEN 'schoolnest_test_app'
    WHEN 'schoolnest_dev' THEN 'schoolnest_dev_app'
  END;
  EXECUTE format('REVOKE ALL ON TABLE schoolnest.password_credentials FROM %I', app_role);
END
$deny$;
COMMIT;
