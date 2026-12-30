-- Exclusivo para las bases nuevas de scripts/puente. Una secuencia no se revierte
-- con ROLLBACK, lo que permite observar incluso intentos abortados de escritura.
DO $guard$ BEGIN
 IF current_setting('cron.launch_active_jobs')<>'off' OR session_user<>'supabase_admin'
    OR (SELECT count(*) FROM puente_test.migrations)<200 OR current_database()<>'postgres'
 THEN RAISE EXCEPTION 'Laboratorio no identificado'; END IF;
END $guard$;

CREATE SCHEMA mcp60;
REVOKE ALL ON SCHEMA mcp60 FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE mcp60.frozen(rel regclass PRIMARY KEY,copy_name text);
CREATE SEQUENCE mcp60.attempts;
CREATE FUNCTION mcp60.monitor() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE relation regclass:=tg_relid; snapshot text:='original_'||tg_relid;
BEGIN
 IF session_user='supabase_admin' AND current_setting('mcp60.seed',true)='qa-local' THEN
   IF NOT EXISTS (SELECT FROM mcp60.frozen x WHERE x.rel=relation) THEN
     EXECUTE format('CREATE UNLOGGED TABLE mcp60.%I AS TABLE %s',snapshot,relation);
     INSERT INTO mcp60.frozen VALUES (relation,snapshot);
   END IF;
   RETURN NULL;
 END IF;
 IF session_user='supabase_auth_admin' AND pg_trigger_depth()>1 AND
   ((tg_table_name='user_profiles' AND tg_op IN ('INSERT','UPDATE')) OR
    (tg_table_name='organizations' AND tg_op='INSERT')) THEN RETURN NULL; END IF;
 IF tg_table_name='ratelimit_buckets' AND session_user='authenticator' AND tg_op IN ('INSERT','UPDATE') THEN RETURN NULL; END IF;
 IF tg_op='UPDATE' AND tg_table_name IN ('erp27_mcp_keys','mcp_accesos') THEN RETURN NULL; END IF;
 PERFORM nextval('mcp60.attempts');
 RAISE EXCEPTION 'Escritura fuera de semilla en %',relation;
END $$;

CREATE FUNCTION mcp60.signin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF session_user='supabase_auth_admin' AND (tg_op<>'UPDATE' OR tg_table_name<>'user_profiles' OR
    (to_jsonb(OLD)-'last_sign_in_at') IS DISTINCT FROM (to_jsonb(NEW)-'last_sign_in_at')) THEN
   PERFORM nextval('mcp60.attempts'); RAISE EXCEPTION 'Efecto adicional durante el inicio de sesión';
 END IF;
 RETURN NULL;
END $$;

CREATE FUNCTION mcp60.quota() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF session_user='authenticator' AND (NEW.bucket_key !~ '^mcp:[a-f0-9-]{36}:[a-f0-9-]{36}$' OR
   NEW.count NOT BETWEEN 1 AND 60 OR (tg_op='UPDATE' AND (NEW.bucket_key<>OLD.bucket_key OR
     (NEW.count<>OLD.count+1 AND NOT (NEW.count=1 AND NEW.window_start>OLD.window_start+interval '60 seconds'))))) THEN
   PERFORM nextval('mcp60.attempts'); RAISE EXCEPTION 'Cambio de cuota ajeno a la consulta';
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION mcp60.technical() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (session_user='supabase_admin' AND current_setting('mcp60.seed',true)='qa-local')
   AND to_jsonb(OLD)-ARRAY['last_used_at','ultimo_uso'] IS DISTINCT FROM to_jsonb(NEW)-ARRAY['last_used_at','ultimo_uso']
 THEN PERFORM nextval('mcp60.attempts'); RAISE EXCEPTION 'Se modificó el acceso'; END IF;
 RETURN NEW;
END $$;

DO $watch$
DECLARE t regclass;
BEGIN
 FOR t IN SELECT oid FROM pg_class WHERE relkind='r' AND relnamespace='public'::regnamespace
   AND NOT relispartition AND NOT EXISTS(SELECT FROM pg_depend WHERE classid='pg_class'::regclass
     AND objid=pg_class.oid AND deptype='e')
   UNION SELECT 'storage.objects'::regclass
 LOOP
   EXECUTE format('CREATE TRIGGER mcp60_guard BEFORE INSERT OR DELETE OR TRUNCATE OR UPDATE ON %s
     FOR EACH STATEMENT EXECUTE FUNCTION mcp60.monitor()',t);
   IF t::text='ratelimit_buckets' THEN
     EXECUTE format('CREATE TRIGGER mcp60_quota AFTER INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION mcp60.quota()',t);
   END IF;
   IF t::text IN ('user_profiles','organizations') THEN
     EXECUTE format('CREATE TRIGGER mcp60_signin AFTER INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION mcp60.signin()',t);
   END IF;
   IF t::text IN ('erp27_mcp_keys','mcp_accesos') THEN
     EXECUTE format('CREATE TRIGGER mcp60_technical BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION mcp60.technical()',t);
   END IF;
 END LOOP;
END $watch$;

-- Copias sólo de referencias sintéticas. Durante las pruebas y la siembra
-- las restricciones y triggers contables permanecen activos.
CREATE FUNCTION mcp60.restore() RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t record; columns_ text;
BEGIN
 IF session_user<>'supabase_admin' OR current_setting('cron.launch_active_jobs')<>'off'
   OR current_setting('mcp60.seed',true) IS DISTINCT FROM 'qa-local' OR (SELECT is_called FROM mcp60.attempts)
   THEN RAISE EXCEPTION 'Restauración no autorizada'; END IF;
 PERFORM set_config('session_replication_role','replica',true);
 FOR t IN SELECT * FROM mcp60.frozen LOOP
   SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO columns_
     FROM pg_attribute WHERE attrelid=t.rel AND attnum>0 AND NOT attisdropped AND attgenerated='';
   EXECUTE format('DELETE FROM %s',t.rel);
   EXECUTE format('INSERT INTO %s(%s) OVERRIDING SYSTEM VALUE SELECT %s FROM mcp60.%I',t.rel,columns_,columns_,t.copy_name);
 END LOOP;
 PERFORM set_config('session_replication_role','origin',true);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA mcp60 FROM PUBLIC;
