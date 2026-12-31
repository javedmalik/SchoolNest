-- Run once as the local postgres administrator, connected to schoolnest_test.
-- No password in this file. Set password separately via pgAdmin or psql \password.
DO $role$
BEGIN
 IF current_database() <> 'schoolnest_test' OR current_setting('server_version_num')::int/10000<>19
 OR current_user<>'postgres' THEN RAISE EXCEPTION 'Use local PostgreSQL 19 postgres on schoolnest_test'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='schoolnest_test_auth') THEN
   RAISE EXCEPTION 'Role already exists; inspect its privileges rather than silently changing it';
 END IF;
 CREATE ROLE schoolnest_test_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
 REVOKE ALL PRIVILEGES ON DATABASE schoolnest_dev FROM schoolnest_test_auth;
 GRANT CONNECT ON DATABASE schoolnest_test TO schoolnest_test_auth;
 IF has_database_privilege('schoolnest_test_auth','schoolnest_dev','CONNECT') THEN
   RAISE EXCEPTION 'Review PUBLIC CONNECT on schoolnest_dev; existing isolation must be retained';
 END IF;
END
$role$;
