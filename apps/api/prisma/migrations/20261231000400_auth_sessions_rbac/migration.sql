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

-- Authorization metadata is global control-plane data, not a tenant data bypass.
-- Separate test auth login provisioned by postgres administrator BEFORE deploy.
DO $auth_role$
BEGIN
 IF current_database()='schoolnest_test' AND NOT EXISTS (
   SELECT 1 FROM pg_roles r WHERE rolname='schoolnest_test_auth' AND rolcanlogin
   AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)
   AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
   AND has_database_privilege(r.rolname,'schoolnest_test','CONNECT')
   AND NOT has_database_privilege(r.rolname,'schoolnest_dev','CONNECT')
 ) THEN RAISE EXCEPTION 'Provision restricted schoolnest_test_auth login before migration'; END IF;
END
$auth_role$;

CREATE TABLE schoolnest.auth_roles (
 role_code text PRIMARY KEY CHECK (role_code ~ '^[A-Z_]{2,32}$'),
 requires_mfa boolean NOT NULL
);
CREATE TABLE schoolnest.auth_role_permissions (
 role_code text NOT NULL REFERENCES schoolnest.auth_roles(role_code) ON DELETE RESTRICT,
 permission_code text NOT NULL CHECK(permission_code ~ '^[a-z_]+[.][a-z_]+$'),
 PRIMARY KEY(role_code,permission_code)
);
CREATE TABLE schoolnest.auth_school_roles (
 school_id uuid NOT NULL, user_id uuid NOT NULL,
 role_code text NOT NULL REFERENCES schoolnest.auth_roles(role_code) ON DELETE RESTRICT,
 PRIMARY KEY(school_id,user_id,role_code),
 CONSTRAINT auth_school_roles_membership_fk FOREIGN KEY(school_id,user_id)
 REFERENCES schoolnest.school_memberships(school_id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX auth_school_roles_user_idx ON schoolnest.auth_school_roles(user_id,school_id);
CREATE TABLE schoolnest.auth_platform_admins (
 user_id uuid PRIMARY KEY REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- seed only non-personal permission catalog. No role assignments or admin.
INSERT INTO schoolnest.auth_roles VALUES
 ('MANAGEMENT',true),('SCHOOL_ADMIN',true),('ACCOUNTANT',true),('HR_ADMIN',true),
 ('TEACHER',false),('PARENT',false),('STUDENT',false),('RECEPTIONIST',false),
 ('TRANSPORT_MANAGER',false),('LIBRARIAN',false),('HOSTEL_WARDEN',false);
-- Minimal reviewed permission surface: expand with each business module.
INSERT INTO schoolnest.auth_role_permissions SELECT role_code,'school.read' FROM schoolnest.auth_roles;
INSERT INTO schoolnest.auth_role_permissions VALUES
 ('MANAGEMENT','school.manage'),('SCHOOL_ADMIN','school.manage');
CREATE TABLE schoolnest.auth_sessions (
 session_id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 credential_version integer NOT NULL CHECK(credential_version>=0),
 auth_method text NOT NULL CHECK(auth_method IN ('PASSWORD','PHONE')),
 mfa_at timestamptz(3),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_seen_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at timestamptz(3) NOT NULL,
 revoked_at timestamptz(3),
 CONSTRAINT auth_session_time CHECK (expires_at>created_at AND last_seen_at>=created_at AND last_seen_at<=expires_at)
);
CREATE INDEX auth_sessions_user_idx ON schoolnest.auth_sessions(user_id,session_id);
CREATE TABLE schoolnest.auth_refresh_tokens (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 session_id uuid NOT NULL REFERENCES schoolnest.auth_sessions(session_id) ON DELETE RESTRICT,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, used_at timestamptz(3)
);
CREATE INDEX auth_refresh_session_idx ON schoolnest.auth_refresh_tokens(session_id);
CREATE TABLE schoolnest.auth_challenges (
 challenge_id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 purpose text NOT NULL CHECK(purpose IN ('PHONE_LOGIN','RESET','MFA_LOGIN')),
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 credential_version integer NOT NULL CHECK(credential_version>=0),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at timestamptz(3) NOT NULL, consumed_at timestamptz(3),
 CONSTRAINT auth_challenge_time CHECK(expires_at>created_at)
);
CREATE INDEX auth_challenges_user_idx ON schoolnest.auth_challenges(user_id,purpose);
CREATE TABLE schoolnest.auth_mfa (
 user_id uuid PRIMARY KEY REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 encrypted_secret text NOT NULL CHECK(length(encrypted_secret) BETWEEN 30 AND 256),
 confirmed_at timestamptz(3), last_step bigint NOT NULL DEFAULT -1,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE schoolnest.auth_recovery_codes (
 user_id uuid NOT NULL REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 used_at timestamptz(3), PRIMARY KEY(user_id,digest)
);
CREATE TABLE schoolnest.auth_events (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 event_code text NOT NULL CHECK(event_code IN ('LOGIN_OK','LOGIN_DENIED','OTP_REQUEST','OTP_DENIED','MFA_DENIED',
 'REFRESH_OK','REFRESH_REUSE','LOGOUT','PASSWORD_CHANGED','RESET_REQUEST','RESET_DENIED','MFA_ENROLLED','SESSION_REVOKED','SCHOOL_SELECTED')),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX auth_events_user_idx ON schoolnest.auth_events(user_id,created_at);
-- All old direct ACLs remain unchanged. Narrow parameterized definer interfaces
-- are for the dedicated TEST auth login only, with fixed search_path.
CREATE FUNCTION schoolnest.auth_state(p_user uuid)
RETURNS TABLE(user_id uuid,active boolean,credential_version integer,must_change boolean,privileged boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT u.user_id,u.status='ACTIVE',coalesce(c.version,0),coalesce(c.must_change_password,false),
 EXISTS(SELECT 1 FROM schoolnest.auth_platform_admins a WHERE a.user_id=u.user_id)
 OR EXISTS(SELECT 1 FROM schoolnest.auth_school_roles ar
 JOIN schoolnest.auth_roles r USING(role_code)
 JOIN schoolnest.school_memberships m USING(school_id,user_id)
 JOIN schoolnest.schools s USING(school_id)
 WHERE ar.user_id=u.user_id AND r.requires_mfa AND m.status='ACTIVE' AND s.status='ACTIVE')
 FROM schoolnest.users u LEFT JOIN schoolnest.password_credentials c USING(user_id)
 WHERE u.user_id=p_user
$f$;
CREATE FUNCTION schoolnest.auth_lookup(p_kind text,p_value text)
RETURNS TABLE(user_id uuid,active boolean,credential_version integer,must_change boolean,privileged boolean,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT st.*,c.password_hash FROM schoolnest.login_identities i
 CROSS JOIN LATERAL schoolnest.auth_state(i.user_id) st
 LEFT JOIN schoolnest.password_credentials c ON c.user_id=i.user_id
 WHERE i.kind::text=p_kind AND i.normalized_value=p_value AND i.verified_at IS NOT NULL
$f$;
CREATE FUNCTION schoolnest.auth_password(p_user uuid)
RETURNS TABLE(password_hash text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT c.password_hash FROM schoolnest.password_credentials c JOIN schoolnest.users u USING(user_id)
 WHERE c.user_id=p_user AND u.status='ACTIVE'
$f$;
CREATE FUNCTION schoolnest.auth_replace_password(p_user uuid,p_version integer,p_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM schoolnest.users u WHERE u.user_id=p_user AND u.status='ACTIVE') THEN RETURN false; END IF;
 IF p_version=0 THEN
  INSERT INTO schoolnest.password_credentials(user_id,password_hash,must_change_password) VALUES(p_user,p_hash,false)
  ON CONFLICT(user_id) DO NOTHING; RETURN FOUND;
 END IF;
 UPDATE schoolnest.password_credentials SET password_hash=p_hash,version=version+1,
 must_change_password=false,password_changed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
 WHERE user_id=p_user AND version=p_version;
 RETURN FOUND;
END
$f$;
CREATE FUNCTION schoolnest.auth_memberships(p_user uuid)
RETURNS TABLE(school_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT m.school_id FROM schoolnest.school_memberships m JOIN schoolnest.schools s USING(school_id)
 JOIN schoolnest.users u USING(user_id)
 WHERE m.user_id=p_user AND m.status='ACTIVE' AND s.status='ACTIVE' AND u.status='ACTIVE'
$f$;
REVOKE ALL ON TABLE schoolnest.auth_roles,schoolnest.auth_role_permissions,schoolnest.auth_school_roles,
 schoolnest.auth_platform_admins,schoolnest.auth_sessions,schoolnest.auth_refresh_tokens,schoolnest.auth_challenges,
 schoolnest.auth_mfa,schoolnest.auth_recovery_codes,schoolnest.auth_events FROM PUBLIC;
REVOKE ALL ON FUNCTION schoolnest.auth_state(uuid),schoolnest.auth_lookup(text,text),schoolnest.auth_password(uuid),
 schoolnest.auth_replace_password(uuid,integer,text),schoolnest.auth_memberships(uuid) FROM PUBLIC;
DO $grants$
DECLARE app_role text;
BEGIN
 app_role:=CASE current_database() WHEN 'schoolnest_test' THEN 'schoolnest_test_app' ELSE 'schoolnest_dev_app' END;
 EXECUTE format('REVOKE ALL ON TABLE schoolnest.auth_roles,schoolnest.auth_role_permissions,schoolnest.auth_school_roles,schoolnest.auth_platform_admins,schoolnest.auth_sessions,schoolnest.auth_refresh_tokens,schoolnest.auth_challenges,schoolnest.auth_mfa,schoolnest.auth_recovery_codes,schoolnest.auth_events FROM %I',app_role);
 EXECUTE format('REVOKE ALL ON FUNCTION schoolnest.auth_state(uuid),schoolnest.auth_lookup(text,text),schoolnest.auth_password(uuid),schoolnest.auth_replace_password(uuid,integer,text),schoolnest.auth_memberships(uuid) FROM %I',app_role);
 IF current_database()='schoolnest_test' THEN
  GRANT USAGE ON SCHEMA schoolnest TO schoolnest_test_auth;
  GRANT SELECT ON schoolnest.auth_roles,schoolnest.auth_role_permissions,schoolnest.auth_school_roles,schoolnest.auth_platform_admins TO schoolnest_test_auth;
  GRANT SELECT,INSERT,UPDATE ON schoolnest.auth_sessions,schoolnest.auth_refresh_tokens,schoolnest.auth_challenges,schoolnest.auth_mfa,schoolnest.auth_recovery_codes TO schoolnest_test_auth;
  GRANT INSERT ON schoolnest.auth_events TO schoolnest_test_auth;
  GRANT EXECUTE ON FUNCTION schoolnest.auth_state(uuid),schoolnest.auth_lookup(text,text),schoolnest.auth_password(uuid),schoolnest.auth_replace_password(uuid,integer,text),schoolnest.auth_memberships(uuid) TO schoolnest_test_auth;
 END IF;
END
$grants$;
COMMIT;
