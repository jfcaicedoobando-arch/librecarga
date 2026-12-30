import assert from "node:assert/strict";
import postgres from "postgres";
import { password, projects } from "../local-config.mjs";

// Observadores de laboratorio. No alteran las filas, no registran sus contenidos y
// detectan incluso una modificación compensada por una segunda escritura.
const instrumentar = `
CREATE TABLE puente_test.escrituras (
  secuencia bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tabla text NOT NULL, operacion text NOT NULL, tecnica boolean NOT NULL
);
REVOKE ALL ON puente_test.escrituras FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION puente_test.observar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tecnica boolean:=false;
BEGIN
 IF TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='ratelimit_buckets' THEN
   tecnica:=true;
 ELSIF TG_OP='UPDATE' AND TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='mcp_accesos' THEN
   tecnica:=(to_jsonb(NEW)-'ultimo_uso')=(to_jsonb(OLD)-'ultimo_uso');
 ELSIF TG_OP='UPDATE' AND TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='erp27_mcp_keys' THEN
   tecnica:=(to_jsonb(NEW)-'last_used_at')=(to_jsonb(OLD)-'last_used_at');
 END IF;
 INSERT INTO puente_test.escrituras(tabla,operacion,tecnica)
   VALUES(TG_TABLE_SCHEMA||'.'||TG_TABLE_NAME,TG_OP,tecnica);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION puente_test.observar() FROM PUBLIC,anon,authenticated,service_role;
DO $$
DECLARE t record;
BEGIN
 FOR t IN SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
   WHERE c.relkind='r' AND (n.nspname IN ('public','storage','mcp_privado','pgmq')
   OR (n.nspname='net' AND c.relname='http_request_queue'))
 LOOP
   EXECUTE format('CREATE TRIGGER qa_mcp_escritura AFTER INSERT OR UPDATE OR DELETE ON %I.%I
     FOR EACH ROW EXECUTE FUNCTION puente_test.observar()',t.nspname,t.relname);
   EXECUTE format('CREATE TRIGGER qa_mcp_truncado AFTER TRUNCATE ON %I.%I
     FOR EACH STATEMENT EXECUTE FUNCTION puente_test.observar()',t.nspname,t.relname);
 END LOOP;
END $$;
CREATE INDEX qa_negocio ON puente_test.escrituras(secuencia) WHERE NOT tecnica;
CREATE INDEX qa_tecnica ON puente_test.escrituras(secuencia) WHERE tecnica;
`;

export async function observadores(informe, terminar) {
  const db = {};
  informe.tablas = {};
  for (const key of ["lc", "lp"]) {
    const pg = postgres({ host: "127.0.0.1", port: projects[key].pg, database: "postgres",
      username: "supabase_admin", password, max: 1, ssl: false, connect_timeout: 15,
      onnotice: () => {}, idle_timeout: 0, max_lifetime: null, prepare: false });
    db[key] = pg;
    terminar.push(() => pg.end({ timeout: 5 }));
    const [id] = await pg`SELECT count(*)::int AS archivos FROM puente_test.migrations`;
    assert.equal(id.archivos, informe.historial[key].archivos);
    await pg.unsafe(instrumentar);
    const [cobertura] = await pg`SELECT count(*)::int AS tablas FROM pg_trigger WHERE tgname='qa_mcp_escritura'`;
    assert(cobertura.tablas > 20);
    informe.tablas[key] = cobertura.tablas;
  }
  async function foto() {
    return Promise.all(Object.entries(db).map(async ([key, pg]) => {
      const [estado] = await pg.unsafe(`SELECT
        coalesce((SELECT max(secuencia) FROM puente_test.escrituras WHERE NOT tecnica),0)::text AS negocio,
        coalesce((SELECT max(secuencia) FROM puente_test.escrituras WHERE tecnica),0)::text AS tecnica,
        (SELECT count(*)::int FROM storage.objects) AS archivos,
        ${key === "lc" ? "(SELECT bool_and(state='paused') FROM public.lp_connections)" :
          "(SELECT bool_and(source_paused) FROM public.lc_links)"} AS pausa`);
      assert.equal(estado.pausa, true, "La integración debe permanecer pausada en " + key);
      return estado;
    }));
  }
  async function sinCambios(antes) {
    const despues = await foto();
    for (const [i, key] of ["lc", "lp"].entries()) {
      assert.equal(despues[i].archivos, antes[i].archivos);
      if (despues[i].negocio !== antes[i].negocio) {
        const cambios = await db[key]`SELECT tabla,operacion,count(*)::int AS filas FROM puente_test.escrituras
          WHERE NOT tecnica AND secuencia>${antes[i].negocio} GROUP BY tabla,operacion`;
        informe.cambios.push({ key, cambios });
        assert.fail("Diferencias en negocio " + JSON.stringify(cambios));
      }
    }
    informe.comprobaciones++;
    return despues.map((d, i) => d.tecnica !== antes[i].tecnica);
  }
  async function actividad() {
    const tecnicas = {};
    for (const [key, pg] of Object.entries(db)) {
      tecnicas[key] = await pg`SELECT tabla,operacion,count(*)::int AS filas FROM puente_test.escrituras
        WHERE tecnica GROUP BY tabla,operacion ORDER BY tabla,operacion`;
      const [red] = await pg`SELECT count(*)::int AS envios FROM puente_test.escrituras WHERE tabla='net.http_request_queue'`;
      assert.equal(red.envios, 0, "Se intentó encolar tráfico externo");
    }
    return tecnicas;
  }
  return { db, foto, sinCambios, actividad };
}
