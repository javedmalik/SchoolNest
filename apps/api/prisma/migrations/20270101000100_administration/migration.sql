BEGIN;
DO $guard$
BEGIN
 IF current_setting('server_version_num')::int/10000<>19 OR session_user<>current_user
 OR NOT ((current_database()='schoolnest_test' AND current_user='schoolnest_test_migrator')
 OR (current_database()='schoolnest_dev' AND current_user='schoolnest_dev_migrator'))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
 THEN RAISE EXCEPTION 'Unexpected administration migration target'; END IF;
END $guard$;

-- Platform metadata, no student/staff details or cross-school domain access.
CREATE TABLE schoolnest.platform_grants (
 user_id uuid NOT NULL REFERENCES schoolnest.auth_platform_admins(user_id) ON DELETE RESTRICT,
 permission text NOT NULL CHECK(permission IN ('directory.read','directory.write','plans.write','invitations.write','audit.read','administrators.manage')),
 PRIMARY KEY(user_id,permission)
);
CREATE TABLE schoolnest.saas_prices (
 tier text NOT NULL CHECK(tier IN ('BASIC','STANDARD','PREMIUM')),
 slab text NOT NULL CHECK(slab IN ('S1','S2','S3','S4','S5','S6','S7','ENTERPRISE')),
 student_cap integer NOT NULL CHECK(student_cap>0),
 monthly_paise integer CHECK(monthly_paise>=0),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(tier,slab)
);
-- PRD capacity examples; prices deliberately unset until approved.
INSERT INTO schoolnest.saas_prices(tier,slab,student_cap)
SELECT tier,slab,cap FROM unnest(ARRAY['BASIC','STANDARD','PREMIUM']) t(tier)
CROSS JOIN (VALUES ('S1',200),('S2',300),('S3',400),('S4',500),('S5',1000),('S6',2000),('S7',5000),('ENTERPRISE',10000)) s(slab,cap);
CREATE TABLE schoolnest.school_subscriptions (
 school_id uuid PRIMARY KEY REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 tier text NOT NULL, slab text NOT NULL,
 billing_cycle text NOT NULL CHECK(billing_cycle IN ('MONTHLY','ANNUAL')),
 status text NOT NULL DEFAULT 'TRIAL' CHECK(status IN ('TRIAL','ACTIVE','PAUSED','CANCELLED')),
 trial_ends_at timestamptz(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP+interval '30 days'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(tier,slab) REFERENCES schoolnest.saas_prices(tier,slab) ON DELETE RESTRICT
);
CREATE TABLE schoolnest.school_features (
 school_id uuid NOT NULL REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 feature text NOT NULL CHECK(feature IN ('students','attendance','academics','fees','communication','transport','ai','workforce','payroll','ai_marking','hostel','white_label','dedicated_support')),
 enabled boolean NOT NULL, PRIMARY KEY(school_id,feature)
);
CREATE TABLE schoolnest.school_admin_profiles (
 school_id uuid PRIMARY KEY REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 board varchar(80) NOT NULL DEFAULT '',
 udise_code varchar(32) NOT NULL DEFAULT '',
 address varchar(400) NOT NULL DEFAULT '',
 primary_color varchar(7) NOT NULL DEFAULT '#3D5EE1' CHECK(primary_color ~ '^#[0-9A-Fa-f]{6}$'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0)
);
-- Typed hierarchy with composite tenant/parent/kind FK. No generic arbitrary JSON documents.
CREATE TABLE schoolnest.school_setup_items (
 school_id uuid NOT NULL REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 item_id uuid NOT NULL DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('BRANCH','YEAR','TERM','CLASS','SECTION','SUBJECT')),
 parent_id uuid, parent_kind text,
 label varchar(120) NOT NULL CHECK(label=btrim(label) AND label<>''),
 address varchar(400) NOT NULL DEFAULT '' CHECK(kind='BRANCH' OR address=''),
 starts_on date, ends_on date,
 archived boolean NOT NULL DEFAULT false,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(school_id,item_id),
 UNIQUE(school_id,item_id,kind),
 UNIQUE NULLS NOT DISTINCT(school_id,kind,parent_id,label),
 FOREIGN KEY(school_id,parent_id,parent_kind) REFERENCES schoolnest.school_setup_items(school_id,item_id,kind) ON DELETE RESTRICT,
 CHECK((kind='TERM' AND parent_id IS NOT NULL AND parent_kind IS NOT NULL AND parent_kind='YEAR')
 OR (kind='SECTION' AND parent_id IS NOT NULL AND parent_kind IS NOT NULL AND parent_kind='CLASS')
 OR (kind IN ('BRANCH','YEAR','CLASS','SUBJECT') AND parent_id IS NULL AND parent_kind IS NULL)),
 CHECK((kind IN ('YEAR','TERM') AND starts_on IS NOT NULL AND ends_on IS NOT NULL AND starts_on<=ends_on)
 OR (kind NOT IN ('YEAR','TERM') AND starts_on IS NULL AND ends_on IS NULL))
);
CREATE INDEX school_setup_kind_idx ON schoolnest.school_setup_items(school_id,kind,archived,label);
CREATE TABLE schoolnest.school_invitations (
 invitation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 school_id uuid NOT NULL REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 email varchar(254) NOT NULL CHECK(email=lower(email) AND email LIKE '%@example.invalid'),
 role_code text NOT NULL REFERENCES schoolnest.auth_roles(role_code) ON DELETE RESTRICT,
 invited_by uuid NOT NULL REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 expires_at timestamptz(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP+interval '7 days'),
 accepted_at timestamptz(3), cancelled_at timestamptz(3),
 CHECK(accepted_at IS NULL OR cancelled_at IS NULL)
);
CREATE INDEX school_invites_school_idx ON schoolnest.school_invitations(school_id,expires_at);
CREATE INDEX school_invites_identity_idx ON schoolnest.school_invitations(email,expires_at);
CREATE UNIQUE INDEX school_invites_pending_idx ON schoolnest.school_invitations(school_id,email) WHERE accepted_at IS NULL AND cancelled_at IS NULL;
-- Custom roles only delegate reviewed setup read permission at this checkpoint.
CREATE TABLE schoolnest.school_custom_roles (
 school_id uuid NOT NULL REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 role_id uuid NOT NULL DEFAULT gen_random_uuid(),
 label varchar(80) NOT NULL CHECK(label=btrim(label) AND label<>''),
 permission text NOT NULL DEFAULT 'setup.read' CHECK(permission='setup.read'),
 PRIMARY KEY(school_id,role_id), UNIQUE(school_id,label)
);
CREATE TABLE schoolnest.school_custom_assignments (
 school_id uuid NOT NULL, role_id uuid NOT NULL, user_id uuid NOT NULL,
 PRIMARY KEY(school_id,role_id,user_id),
 FOREIGN KEY(school_id,role_id) REFERENCES schoolnest.school_custom_roles(school_id,role_id) ON DELETE RESTRICT,
 FOREIGN KEY(school_id,user_id) REFERENCES schoolnest.school_memberships(school_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX school_custom_actor_idx ON schoolnest.school_custom_assignments(school_id,user_id);
CREATE TABLE schoolnest.administration_events (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES schoolnest.users(user_id) ON DELETE RESTRICT,
 school_id uuid REFERENCES schoolnest.schools(school_id) ON DELETE RESTRICT,
 action text NOT NULL, target_id uuid,
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX administration_events_scope_idx ON schoolnest.administration_events(school_id,created_at DESC,event_id);

-- School domain tables are FORCE RLS even for migration owner. Only the
-- reviewed definer function sets transaction-local school context.
DO $acl$
DECLARE t text; app_role text:=current_database()||'_app';
BEGIN
 FOREACH t IN ARRAY ARRAY['platform_grants','saas_prices','school_subscriptions','school_features','school_admin_profiles','school_setup_items','school_invitations','school_custom_roles','school_custom_assignments','administration_events'] LOOP
  EXECUTE format('REVOKE ALL ON TABLE schoolnest.%I FROM PUBLIC,%I',t,app_role);
  IF current_database()='schoolnest_test' THEN
   EXECUTE format('REVOKE ALL ON TABLE schoolnest.%I FROM schoolnest_test_auth',t);
  END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['school_admin_profiles','school_setup_items','school_custom_roles','school_custom_assignments'] LOOP
  EXECUTE format('ALTER TABLE schoolnest.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE schoolnest.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY administration_scope ON schoolnest.%I TO %I USING (school_id=(SELECT schoolnest.current_school_id())) WITH CHECK (school_id=(SELECT schoolnest.current_school_id()))',t,current_user);
 END LOOP;
END $acl$;

CREATE FUNCTION schoolnest.administration_entitlements(p_school uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $ent$
 SELECT coalesce(jsonb_object_agg(f.feature,
   CASE WHEN s.status<>'ACTIVE' OR sub.school_id IS NULL OR sub.status IN ('PAUSED','CANCELLED') OR (sub.status='TRIAL' AND sub.trial_ends_at<=CURRENT_TIMESTAMP)
    THEN false ELSE coalesce(o.enabled, f.minimum_tier<=CASE WHEN sub.status='TRIAL' THEN 2 WHEN sub.tier='BASIC' THEN 1 WHEN sub.tier='STANDARD' THEN 2 ELSE 3 END) END),'{}'::jsonb)
 FROM (VALUES ('students',1),('attendance',1),('academics',1),('fees',1),('communication',1),('transport',1),
 ('ai',2),('workforce',2),('payroll',2),('ai_marking',3),('hostel',3),('white_label',3),('dedicated_support',3)) f(feature,minimum_tier)
 JOIN schoolnest.schools s ON s.school_id=p_school
 LEFT JOIN schoolnest.school_subscriptions sub ON sub.school_id=s.school_id
 LEFT JOIN schoolnest.school_features o ON o.school_id=s.school_id AND o.feature=f.feature
$ent$;
REVOKE ALL ON FUNCTION schoolnest.administration_entitlements(uuid) FROM PUBLIC;
CREATE FUNCTION schoolnest.administration_call(p_actor uuid,p_session uuid,p_school uuid,p_action text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
 scope_id uuid; target uuid; parent schoolnest.school_setup_items%ROWTYPE;
 n integer; platform_permission text; manages boolean; can_read boolean;
 r jsonb; action_kind text; email_value text; role_value text;
 invite schoolnest.school_invitations%ROWTYPE; prior_state text;
BEGIN
 -- Session must be live, bound to actor, credential version and (where
 -- required below) confirmed password MFA. No browser-supplied actor ID.
 IF session_user<>'schoolnest_test_auth' OR current_database()<>'schoolnest_test' THEN
  RAISE insufficient_privilege;
 END IF;
 IF NOT EXISTS(
 SELECT 1 FROM schoolnest.auth_sessions a JOIN schoolnest.users u USING(user_id)
 LEFT JOIN schoolnest.password_credentials c USING(user_id)
 WHERE a.session_id=p_session AND a.user_id=p_actor AND u.status='ACTIVE'
 AND a.revoked_at IS NULL AND a.expires_at>CURRENT_TIMESTAMP
 AND a.last_seen_at>CURRENT_TIMESTAMP-interval '30 minutes'
 AND a.credential_version=coalesce(c.version,0) AND NOT coalesce(c.must_change_password,false)
 FOR UPDATE OF a) THEN RAISE insufficient_privilege; END IF;
 -- All privileged mutations and platform reads require password + confirmed MFA.
 IF p_action NOT IN ('access','invitations.mine') AND NOT EXISTS(
 SELECT 1 FROM schoolnest.auth_sessions a JOIN schoolnest.auth_mfa m USING(user_id)
 WHERE a.session_id=p_session AND a.auth_method='PASSWORD' AND a.mfa_at IS NOT NULL
 AND m.confirmed_at IS NOT NULL) THEN RAISE insufficient_privilege; END IF;

 IF p_action='access' THEN
  RETURN jsonb_build_object('platform',coalesce((SELECT jsonb_agg(permission ORDER BY permission) FROM schoolnest.platform_grants WHERE user_id=p_actor),'[]'::jsonb),
   'schools',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY name) FROM (SELECT s.school_id,s.name FROM schoolnest.auth_memberships(p_actor) m JOIN schoolnest.schools s USING(school_id)) a),'[]'::jsonb),
   'school',p_school,'mfa',EXISTS(SELECT 1 FROM schoolnest.auth_sessions a JOIN schoolnest.auth_mfa m USING(user_id) WHERE a.session_id=p_session AND a.auth_method='PASSWORD' AND a.mfa_at IS NOT NULL AND m.confirmed_at IS NOT NULL));
 END IF;

 IF p_action LIKE 'platform.%' THEN
  platform_permission:=CASE p_action
   WHEN 'platform.list' THEN 'directory.read' WHEN 'platform.create' THEN 'directory.write'
   WHEN 'platform.status' THEN 'directory.write' WHEN 'platform.edit' THEN 'directory.write' WHEN 'platform.details' THEN 'directory.read'
   WHEN 'platform.subscription' THEN 'plans.write' WHEN 'platform.price' THEN 'plans.write'
   WHEN 'platform.feature' THEN 'plans.write' WHEN 'platform.invite' THEN 'invitations.write'
   WHEN 'platform.cancel_invite' THEN 'invitations.write' WHEN 'platform.admin_member_status' THEN 'invitations.write' WHEN 'platform.audit' THEN 'audit.read'
   WHEN 'platform.admins' THEN 'administrators.manage' WHEN 'platform.grant' THEN 'administrators.manage' END;
  IF platform_permission IS NULL OR NOT EXISTS(SELECT 1 FROM schoolnest.platform_grants WHERE user_id=p_actor AND permission=platform_permission) THEN RAISE insufficient_privilege; END IF;
  IF p_action='platform.list' THEN
   RETURN jsonb_build_object(
    'counts',(SELECT jsonb_object_agg(status,total) FROM (SELECT status::text,count(*) total FROM schoolnest.schools GROUP BY status) a),
    'schools',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT school_id,school_code,name,status::text,version,region FROM schoolnest.schools
      WHERE (coalesce(p_data->>'query','')='' OR strpos(lower(name),lower(p_data->>'query'))>0 OR strpos(school_code,lower(p_data->>'query'))>0)
      AND (coalesce(p_data->>'status','')='' OR status::text=p_data->>'status') ORDER BY school_code LIMIT 25 OFFSET coalesce((p_data->>'offset')::integer,0)) a),'[]'::jsonb),
    'prices',(SELECT jsonb_agg(to_jsonb(a) ORDER BY tier,student_cap) FROM schoolnest.saas_prices a));
  ELSIF p_action='platform.create' THEN
   INSERT INTO schoolnest.schools(school_code,name,region,timezone) VALUES(p_data->>'code',p_data->>'name',nullif(p_data->>'region',''),'Asia/Kolkata') RETURNING school_id INTO scope_id;
   INSERT INTO schoolnest.school_subscriptions(school_id,tier,slab,billing_cycle) VALUES(scope_id,p_data->>'tier',p_data->>'slab',p_data->>'cycle');
   target:=scope_id;
  ELSIF p_action='platform.price' THEN
   UPDATE schoolnest.saas_prices SET monthly_paise=(p_data->>'monthlyPaise')::integer,version=version+1 WHERE tier=p_data->>'tier' AND slab=p_data->>'slab' AND version=(p_data->>'version')::integer;
   IF NOT FOUND THEN RAISE serialization_failure; END IF;
  ELSIF p_action='platform.admins' THEN
   RETURN jsonb_build_object('administrators',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (
    SELECT u.user_id,u.display_name,u.status::text,coalesce((SELECT jsonb_agg(permission ORDER BY permission) FROM schoolnest.platform_grants WHERE user_id=u.user_id),'[]'::jsonb) AS permissions
    FROM schoolnest.auth_platform_admins p JOIN schoolnest.users u USING(user_id) ORDER BY u.display_name,u.user_id LIMIT 100 OFFSET coalesce((p_data->>'offset')::int,0)) a),'[]'::jsonb));
  ELSIF p_action='platform.grant' THEN
   -- Serialize changes and recheck the acting administrator inside the lock.
   PERFORM pg_advisory_xact_lock(1489032201);
   IF NOT EXISTS(SELECT 1 FROM schoolnest.platform_grants WHERE user_id=p_actor AND permission='administrators.manage') THEN RAISE insufficient_privilege; END IF;
   target:=(p_data->>'id')::uuid;
   IF target=p_actor OR NOT EXISTS(SELECT 1 FROM schoolnest.auth_platform_admins JOIN schoolnest.users USING(user_id) WHERE user_id=target AND status='ACTIVE') THEN RAISE insufficient_privilege; END IF;
   IF (p_data->>'enabled')::boolean THEN
    IF NOT EXISTS(SELECT 1 FROM schoolnest.platform_grants WHERE user_id=p_actor AND permission=p_data->>'permission') THEN RAISE insufficient_privilege; END IF;
    INSERT INTO schoolnest.platform_grants VALUES(target,p_data->>'permission') ON CONFLICT DO NOTHING;
   ELSE DELETE FROM schoolnest.platform_grants WHERE user_id=target AND permission=p_data->>'permission'; END IF;
  ELSIF p_action='platform.audit' THEN
   RETURN jsonb_build_object('events',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT event_id,actor_id,school_id,action,target_id,created_at FROM schoolnest.administration_events ORDER BY created_at DESC,event_id DESC LIMIT 50 OFFSET coalesce((p_data->>'offset')::integer,0)) x),'[]'::jsonb));
  ELSE
   scope_id:=(p_data->>'schoolId')::uuid;
   SELECT status::text INTO prior_state FROM schoolnest.schools WHERE school_id=scope_id FOR UPDATE;
   IF NOT FOUND THEN RAISE no_data_found; END IF;
   IF p_action='platform.details' THEN
    RETURN jsonb_build_object('subscription',(SELECT to_jsonb(a) FROM schoolnest.school_subscriptions a WHERE school_id=scope_id),
      'entitlements',schoolnest.administration_entitlements(scope_id),'features',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM schoolnest.school_features a WHERE school_id=scope_id),'[]'::jsonb),
      'administrators',CASE WHEN EXISTS(SELECT 1 FROM schoolnest.platform_grants WHERE user_id=p_actor AND permission='invitations.write') THEN coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM
       (SELECT m.user_id,u.display_name,m.status::text,m.version FROM schoolnest.school_memberships m JOIN schoolnest.users u USING(user_id)
        JOIN schoolnest.auth_school_roles rr ON rr.school_id=m.school_id AND rr.user_id=m.user_id AND rr.role_code='SCHOOL_ADMIN'
        WHERE m.school_id=scope_id ORDER BY u.display_name,m.user_id LIMIT 100) a),'[]'::jsonb) ELSE '[]'::jsonb END,
      'invitations',CASE WHEN EXISTS(SELECT 1 FROM schoolnest.platform_grants WHERE user_id=p_actor AND permission='invitations.write') THEN coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT invitation_id,email,role_code,expires_at,accepted_at,cancelled_at FROM schoolnest.school_invitations WHERE school_id=scope_id ORDER BY expires_at DESC LIMIT 50) a),'[]'::jsonb) ELSE '[]'::jsonb END);
   END IF;
   IF prior_state='ARCHIVED' THEN RAISE serialization_failure; END IF;
   IF p_action='platform.status' THEN
    IF NOT ((prior_state='PENDING' AND p_data->>'status' IN ('ACTIVE','ARCHIVED')) OR
     (prior_state='ACTIVE' AND p_data->>'status' IN ('SUSPENDED','ARCHIVED')) OR
     (prior_state='SUSPENDED' AND p_data->>'status' IN ('ACTIVE','ARCHIVED'))) THEN RAISE serialization_failure; END IF;
    IF p_data->>'status'='ACTIVE' AND NOT EXISTS(SELECT 1 FROM schoolnest.school_subscriptions WHERE school_id=scope_id) THEN RAISE serialization_failure; END IF;
    UPDATE schoolnest.schools SET status=(p_data->>'status')::schoolnest.school_status,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE school_id=scope_id AND version=(p_data->>'version')::int;
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
   ELSIF p_action='platform.edit' THEN
    UPDATE schoolnest.schools SET name=p_data->>'name',region=nullif(p_data->>'region',''),version=version+1,updated_at=CURRENT_TIMESTAMP
     WHERE school_id=scope_id AND version=(p_data->>'version')::int;
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
   ELSIF p_action='platform.subscription' THEN
    UPDATE schoolnest.school_subscriptions SET tier=p_data->>'tier',slab=p_data->>'slab',billing_cycle=p_data->>'cycle',status=p_data->>'status',version=version+1
      WHERE school_id=scope_id AND version=(p_data->>'version')::int AND (status<>'CANCELLED');
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
   ELSIF p_action='platform.feature' THEN
    INSERT INTO schoolnest.school_features VALUES(scope_id,p_data->>'feature',(p_data->>'enabled')::boolean)
      ON CONFLICT(school_id,feature) DO UPDATE SET enabled=excluded.enabled;
   ELSIF p_action='platform.invite' THEN
    IF prior_state NOT IN ('ACTIVE','PENDING') THEN RAISE serialization_failure; END IF;
    email_value:=p_data->>'email'; role_value:='SCHOOL_ADMIN';
   ELSIF p_action='platform.admin_member_status' THEN
    target:=(p_data->>'id')::uuid;
    IF NOT EXISTS(SELECT 1 FROM schoolnest.auth_school_roles WHERE school_id=scope_id AND user_id=target AND role_code='SCHOOL_ADMIN') THEN RAISE insufficient_privilege; END IF;
    IF p_data->>'status'='SUSPENDED' AND NOT EXISTS(
     SELECT 1 FROM schoolnest.school_memberships m JOIN schoolnest.auth_school_roles rr USING(school_id,user_id) JOIN schoolnest.users u USING(user_id)
     WHERE m.school_id=scope_id AND m.user_id<>target AND m.status='ACTIVE' AND u.status='ACTIVE' AND rr.role_code='SCHOOL_ADMIN') THEN RAISE serialization_failure; END IF;
    UPDATE schoolnest.school_memberships SET status=(p_data->>'status')::schoolnest.membership_status,version=version+1,updated_at=CURRENT_TIMESTAMP
      WHERE school_id=scope_id AND user_id=target AND version=(p_data->>'version')::int AND status IN ('ACTIVE','SUSPENDED') AND status::text<>p_data->>'status';
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
   ELSIF p_action='platform.cancel_invite' THEN
    UPDATE schoolnest.school_invitations SET cancelled_at=CURRENT_TIMESTAMP WHERE school_id=scope_id AND invitation_id=(p_data->>'id')::uuid AND accepted_at IS NULL AND cancelled_at IS NULL;
    IF NOT FOUND THEN RAISE no_data_found; END IF; target:=(p_data->>'id')::uuid;
   END IF;
  END IF;
 ELSIF p_action='invitations.mine' THEN
  RETURN jsonb_build_object('invitations',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
   SELECT i.invitation_id,i.school_id,s.name,i.role_code,i.expires_at FROM schoolnest.school_invitations i JOIN schoolnest.schools s USING(school_id)
   JOIN schoolnest.login_identities l ON l.normalized_value=i.email AND l.kind='EMAIL' AND l.verified_at IS NOT NULL AND l.user_id=p_actor
   WHERE i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at>CURRENT_TIMESTAMP AND s.status='ACTIVE' ORDER BY i.expires_at LIMIT 50) x),'[]'::jsonb));
 ELSIF p_action='invitations.accept' THEN
  -- Lock school first to serialize lifecycle transitions with acceptance.
  SELECT i.school_id INTO scope_id FROM schoolnest.school_invitations i WHERE i.invitation_id=(p_data->>'id')::uuid;
  PERFORM 1 FROM schoolnest.schools WHERE school_id=scope_id AND status='ACTIVE' FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  SELECT i.* INTO invite FROM schoolnest.school_invitations i JOIN schoolnest.login_identities l ON l.normalized_value=i.email AND l.kind='EMAIL' AND l.verified_at IS NOT NULL AND l.user_id=p_actor
   WHERE i.invitation_id=(p_data->>'id')::uuid AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at>CURRENT_TIMESTAMP FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF EXISTS(SELECT 1 FROM schoolnest.school_memberships WHERE school_id=scope_id AND user_id=p_actor AND status<>'ACTIVE') THEN RAISE insufficient_privilege; END IF;
  INSERT INTO schoolnest.school_memberships(school_id,user_id,status) VALUES(scope_id,p_actor,'ACTIVE') ON CONFLICT DO NOTHING;
  INSERT INTO schoolnest.auth_school_roles VALUES(scope_id,p_actor,invite.role_code) ON CONFLICT DO NOTHING;
  UPDATE schoolnest.school_invitations SET accepted_at=CURRENT_TIMESTAMP WHERE invitation_id=invite.invitation_id;
  target:=invite.invitation_id;
 ELSIF p_action LIKE 'school.%' THEN
  scope_id:=p_school;
  PERFORM 1 FROM schoolnest.schools WHERE school_id=scope_id AND status='ACTIVE' FOR UPDATE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF NOT EXISTS(SELECT 1 FROM schoolnest.school_memberships WHERE school_id=scope_id AND user_id=p_actor AND status='ACTIVE') THEN RAISE insufficient_privilege; END IF;
  PERFORM set_config('schoolnest.school_id',scope_id::text,true);
  SELECT EXISTS(SELECT 1 FROM schoolnest.auth_school_roles r JOIN schoolnest.auth_role_permissions p USING(role_code) WHERE r.school_id=scope_id AND r.user_id=p_actor AND p.permission_code='school.manage') INTO manages;
  SELECT manages OR EXISTS(SELECT 1 FROM schoolnest.school_custom_assignments a JOIN schoolnest.school_custom_roles r USING(school_id,role_id) WHERE a.school_id=scope_id AND a.user_id=p_actor AND r.permission='setup.read') INTO can_read;
  IF NOT can_read OR (NOT manages AND p_action<>'school.details') THEN RAISE insufficient_privilege; END IF;
  IF p_action='school.details' THEN
   r:=jsonb_build_object('school',(SELECT jsonb_build_object('school_id',school_id,'name',name,'code',school_code,'region',region) FROM schoolnest.schools WHERE school_id=scope_id),
    'profile',(SELECT to_jsonb(a) FROM schoolnest.school_admin_profiles a WHERE school_id=scope_id),
    'items',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT * FROM schoolnest.school_setup_items WHERE school_id=scope_id ORDER BY kind,label LIMIT 100 OFFSET coalesce((p_data->>'offset')::int,0)) a),'[]'::jsonb),
    'totalItems',(SELECT count(*) FROM schoolnest.school_setup_items WHERE school_id=scope_id),
    'manage',manages,'entitlements',schoolnest.administration_entitlements(scope_id),'subscription',(SELECT to_jsonb(a) FROM schoolnest.school_subscriptions a WHERE school_id=scope_id),'features',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM schoolnest.school_features a WHERE school_id=scope_id),'[]'::jsonb));
   IF manages THEN r:=r||jsonb_build_object(
    'members',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT m.user_id,u.display_name,m.status::text,m.version,coalesce((SELECT jsonb_agg(role_code ORDER BY role_code) FROM schoolnest.auth_school_roles r WHERE r.school_id=m.school_id AND r.user_id=m.user_id),'[]'::jsonb) roles FROM schoolnest.school_memberships m JOIN schoolnest.users u USING(user_id) WHERE m.school_id=scope_id ORDER BY u.display_name,m.user_id LIMIT 100 OFFSET coalesce((p_data->>'memberOffset')::int,0)) a),'[]'::jsonb),
    'invitations',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT invitation_id,email,role_code,expires_at,accepted_at,cancelled_at FROM schoolnest.school_invitations WHERE school_id=scope_id ORDER BY expires_at DESC LIMIT 50) a),'[]'::jsonb),
    'roles',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM schoolnest.school_custom_roles a WHERE school_id=scope_id),'[]'::jsonb),
    'assignments',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM (SELECT * FROM schoolnest.school_custom_assignments WHERE school_id=scope_id ORDER BY role_id,user_id LIMIT 500) a),'[]'::jsonb)); END IF;
   RETURN r;
  ELSIF p_action='school.profile' THEN
   INSERT INTO schoolnest.school_admin_profiles(school_id,board,udise_code,address,primary_color) SELECT scope_id,p_data->>'board',p_data->>'udise',p_data->>'address',p_data->>'color' WHERE (p_data->>'version')::int=0 ON CONFLICT DO NOTHING;
   IF NOT FOUND THEN
    UPDATE schoolnest.school_admin_profiles SET board=p_data->>'board',udise_code=p_data->>'udise',address=p_data->>'address',primary_color=p_data->>'color',version=version+1 WHERE school_id=scope_id AND version=(p_data->>'version')::int;
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
   END IF;
  ELSIF p_action='school.item' THEN
   action_kind:=p_data->>'kind'; target:=(p_data->>'parentId')::uuid;
   IF target IS NOT NULL THEN
    SELECT * INTO parent FROM schoolnest.school_setup_items WHERE school_id=scope_id AND item_id=target AND NOT archived;
    IF NOT FOUND THEN RAISE foreign_key_violation; END IF;
    IF action_kind='TERM' AND ((p_data->>'startsOn')::date<parent.starts_on OR (p_data->>'endsOn')::date>parent.ends_on) THEN RAISE check_violation; END IF;
   END IF;
   IF (p_data->>'id') IS NULL THEN
    INSERT INTO schoolnest.school_setup_items(school_id,kind,parent_id,parent_kind,label,address,starts_on,ends_on)
     VALUES(scope_id,action_kind,target,parent.kind,p_data->>'label',coalesce(p_data->>'address',''),(p_data->>'startsOn')::date,(p_data->>'endsOn')::date) RETURNING item_id INTO target;
   ELSE
    -- Parent/kind immutable; term ranges must stay in year. Year changes
    -- cannot exclude existing terms.
    IF action_kind='YEAR' AND EXISTS(SELECT 1 FROM schoolnest.school_setup_items WHERE school_id=scope_id AND parent_id=(p_data->>'id')::uuid AND (starts_on<(p_data->>'startsOn')::date OR ends_on>(p_data->>'endsOn')::date)) THEN RAISE check_violation; END IF;
    UPDATE schoolnest.school_setup_items SET label=p_data->>'label',address=coalesce(p_data->>'address',''),starts_on=(p_data->>'startsOn')::date,ends_on=(p_data->>'endsOn')::date,version=version+1
     WHERE school_id=scope_id AND item_id=(p_data->>'id')::uuid AND version=(p_data->>'version')::int AND NOT archived AND kind=action_kind AND parent_id IS NOT DISTINCT FROM target RETURNING item_id INTO target;
    IF NOT FOUND THEN RAISE serialization_failure; END IF;
   END IF;
  ELSIF p_action='school.archive_item' THEN
   target:=(p_data->>'id')::uuid;
   IF EXISTS(SELECT 1 FROM schoolnest.school_setup_items WHERE school_id=scope_id AND parent_id=target AND NOT archived) THEN RAISE serialization_failure; END IF;
   UPDATE schoolnest.school_setup_items SET archived=true,version=version+1 WHERE school_id=scope_id AND item_id=target AND version=(p_data->>'version')::int AND NOT archived;
   IF NOT FOUND THEN RAISE serialization_failure; END IF;
  ELSIF p_action='school.invite' THEN
   email_value:=p_data->>'email'; role_value:=p_data->>'role';
   IF role_value IS NULL OR role_value NOT IN ('TEACHER','RECEPTIONIST','ACCOUNTANT','HR_ADMIN','PARENT','STUDENT','TRANSPORT_MANAGER','LIBRARIAN','HOSTEL_WARDEN') THEN RAISE insufficient_privilege; END IF;
  ELSIF p_action='school.cancel_invite' THEN
   target:=(p_data->>'id')::uuid;
   UPDATE schoolnest.school_invitations SET cancelled_at=CURRENT_TIMESTAMP WHERE school_id=scope_id AND invitation_id=target AND role_code<>'SCHOOL_ADMIN' AND accepted_at IS NULL AND cancelled_at IS NULL;
   IF NOT FOUND THEN RAISE no_data_found; END IF;
  ELSIF p_action='school.member_status' THEN
   target:=(p_data->>'id')::uuid;
   IF target=p_actor OR EXISTS(SELECT 1 FROM schoolnest.auth_school_roles WHERE school_id=scope_id AND user_id=target AND role_code IN ('SCHOOL_ADMIN','MANAGEMENT')) THEN RAISE insufficient_privilege; END IF;
   UPDATE schoolnest.school_memberships SET status=(p_data->>'status')::schoolnest.membership_status,version=version+1,updated_at=CURRENT_TIMESTAMP
    WHERE school_id=scope_id AND user_id=target AND version=(p_data->>'version')::int AND status IN ('ACTIVE','SUSPENDED') AND status::text<>p_data->>'status';
   IF NOT FOUND THEN RAISE serialization_failure; END IF;
  ELSIF p_action='school.custom_role' THEN
   IF (SELECT count(*) FROM schoolnest.school_custom_roles WHERE school_id=scope_id)>=100 THEN RAISE serialization_failure; END IF;
   INSERT INTO schoolnest.school_custom_roles(school_id,label) VALUES(scope_id,p_data->>'label') RETURNING role_id INTO target;
  ELSIF p_action='school.assign_role' THEN
   target:=(p_data->>'id')::uuid;
   IF NOT EXISTS(SELECT 1 FROM schoolnest.school_memberships WHERE school_id=scope_id AND user_id=target AND status='ACTIVE') THEN RAISE insufficient_privilege; END IF;
   IF (p_data->>'enabled')::boolean THEN
    INSERT INTO schoolnest.school_custom_assignments VALUES(scope_id,(p_data->>'roleId')::uuid,target) ON CONFLICT DO NOTHING;
   ELSE DELETE FROM schoolnest.school_custom_assignments WHERE school_id=scope_id AND role_id=(p_data->>'roleId')::uuid AND user_id=target; END IF;
  ELSIF p_action='school.audit' THEN
   RETURN jsonb_build_object('events',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT event_id,actor_id,action,target_id,created_at FROM schoolnest.administration_events WHERE school_id=scope_id AND action NOT LIKE 'platform.%' ORDER BY created_at DESC,event_id DESC LIMIT 50 OFFSET coalesce((p_data->>'offset')::int,0)) x),'[]'::jsonb));
  ELSE RAISE invalid_parameter_value;
  END IF;
 ELSE RAISE invalid_parameter_value;
 END IF;
 IF email_value IS NOT NULL THEN
  -- Cancel expired pending invitation before issuing a replacement.
  UPDATE schoolnest.school_invitations SET cancelled_at=CURRENT_TIMESTAMP WHERE school_id=scope_id AND email=email_value AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at<=CURRENT_TIMESTAMP;
  INSERT INTO schoolnest.school_invitations(school_id,email,role_code,invited_by) VALUES(scope_id,email_value,role_value,p_actor) RETURNING invitation_id INTO target;
 END IF;
 INSERT INTO schoolnest.administration_events(actor_id,school_id,action,target_id) VALUES(p_actor,scope_id,p_action,target);
 RETURN jsonb_build_object('changed',true,'schoolId',scope_id,'id',target);
EXCEPTION
 WHEN insufficient_privilege THEN RETURN '{"error":"DENIED"}'::jsonb;
 WHEN unique_violation OR serialization_failure THEN RETURN '{"error":"CONFLICT"}'::jsonb;
 WHEN no_data_found THEN RETURN '{"error":"NOT_FOUND"}'::jsonb;
 WHEN check_violation OR foreign_key_violation OR not_null_violation OR data_exception OR invalid_parameter_value THEN RETURN '{"error":"INVALID"}'::jsonb;
END $fn$;
REVOKE ALL ON FUNCTION schoolnest.administration_call(uuid,uuid,uuid,text,jsonb) FROM PUBLIC;
DO $grant$
BEGIN
 EXECUTE format('REVOKE ALL ON FUNCTION schoolnest.administration_call(uuid,uuid,uuid,text,jsonb) FROM %I',current_database()||'_app');
 IF current_database()='schoolnest_test' THEN
  GRANT EXECUTE ON FUNCTION schoolnest.administration_call(uuid,uuid,uuid,text,jsonb) TO schoolnest_test_auth;
 END IF;
END $grant$;
COMMIT;
