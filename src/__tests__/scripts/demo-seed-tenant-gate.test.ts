import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { scanFile } from "@/../scripts/audit-migrations";
import { extractDumpFunction } from "@/test/helpers/extractDumpFunction";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const forwardFile = "20261013210000_guard_demo_cleanup_tenant_graph.sql";
const sql = read(`supabase/migrations/${forwardFile}`);
const baseline = read("supabase/schema/baseline.sql");
const core = extractDumpFunction(baseline, "public.seed_demo_organization_core").body;
const rootBlock = sql.split("v_roots := ARRAY[")[1].split("];", 1)[0];
const roots = [...rootBlock.matchAll(/'public\.(\w+)'::regclass/g)].map((m) => m[1]);
const globalBlock = sql.split("v_globals := array_remove(ARRAY[")[1].split("], NULL::oid)", 1)[0];
const globals = new Set([...globalBlock.matchAll(/to_regclass\('public\.(\w+)'\)/g)].map((m) => m[1]));
const tables = new Map([...baseline.matchAll(/CREATE TABLE public\.(\w+) \(\n([\s\S]*?)\n\);/g)]
  .map((m) => [m[1], m[2]]));
const edges = [...baseline.matchAll(/ALTER TABLE ONLY public\.(\w+)\s+ADD CONSTRAINT (\w+) FOREIGN KEY \((.*?)\) REFERENCES public\.(\w+)\((.*?)\)([^;]*);/g)]
  .map((m) => ({ child: m[1], name: m[2], childKeys: m[3].split(", "), parent: m[4], parentKeys: m[5].split(", "), action: m[6] }));
const graph = new Set(roots);
for (let previousSize = -1; previousSize !== graph.size;) {
  previousSize = graph.size;
  for (const edge of edges) {
    if (graph.has(edge.child) && !globals.has(edge.child)) graph.add(edge.parent);
    if (graph.has(edge.parent) && !globals.has(edge.parent)) graph.add(edge.child);
  }
}

// Structural contracts only. Runtime acceptance requires the separate disposable
// PostgreSQL fixture and two-session tests; these assertions are not an SQL engine.
describe("forward demo cleanup fail-closed tenant graph contract", () => {
  it("passes the real migration guard without changing historical replay ownership", () => {
    expect(scanFile(forwardFile, sql)).toEqual([]);
    const mapping = JSON.parse(read("drizzle/replay.json")) as { file: string; replays: string[] }[];
    expect(mapping.find((entry) => entry.file === "0014_demo_seed_limpia_agentes.sql")?.replays)
      .toEqual(["20261013204000_replay_demo_seed_limpia_agentes.sql"]);
    expect(mapping.some((entry) => entry.replays.includes(forwardFile))).toBe(false);
  });
  it("keeps authorization, lock and cooldown before the gate, and the whole gate before business DML", () => {
    const ordered = ["LC_SEED_DEMO_NO_AUTORIZADO", "PERFORM pg_advisory_xact_lock", "RETURN false;",
      "current_setting('transaction_isolation')", "EXECUTE v_graph_sql INTO v_graph", "LOCK TABLE ONLY",
      "EXECUTE v_graph_sql INTO v_after", "v_after_fingerprint IS DISTINCT FROM v_fingerprint",
      "INTO v_bad USING v_org", "IF v_bad THEN", "UPDATE public.crm_solicitudes_pricing",
      "DELETE FROM public.costeo_cargos_fob_agente", "PERFORM public.seed_demo_organization_core()",
      "INSERT INTO public.demo_seed_state"];
    const offsets = ordered.map((needle) => sql.indexOf(needle));
    expect(offsets.every((n) => n >= 0)).toBe(true);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(sql.slice(0, sql.indexOf("UPDATE public.crm_solicitudes_pricing")))
      .not.toMatch(/(?:UPDATE|DELETE FROM|INSERT INTO|TRUNCATE)\s+public\./);
  });
  it("covers every direct DELETE root and all reviewed core mutation targets", () => {
    const coreDeletes = [...core.matchAll(/DELETE FROM public\.(\w+)/g)].map((m) => m[1]);
    expect(coreDeletes).toHaveLength(10);
    expect(coreDeletes).not.toContain("clientes");
    expect(coreDeletes).not.toContain("contactos_cliente");
    expect(roots).toHaveLength(16);
    expect(new Set(roots).size).toBe(roots.length);
    for (const table of coreDeletes) expect(roots).toContain(table);
    for (const mutation of core.matchAll(/(?:DELETE FROM|UPDATE|INSERT INTO) public\.(\w+)/g)) {
      expect(graph.has(mutation[1]), `unrepresented core mutation: ${mutation[1]}`).toBe(true);
      expect(globals.has(mutation[1]), `core mutates a shared endpoint: ${mutation[1]}`).toBe(false);
    }
  });
  it("rejects the newly unsupported graph shape without treating tenant children as global tables", () => {
    expect(graph.size).toBeGreaterThan(80);
    expect([...globals].sort()).toEqual(["navieras", "organizations", "puertos", "tipos_contenedor"]);
    const unsupported: string[] = [];
    for (const name of graph) {
      const table = tables.get(name);
      expect(table, name).toBeDefined();
      if (globals.has(name)) {
        expect(table).not.toMatch(/\borganization_id\b/);
        expect(table).toMatch(/\bid uuid\b/);
      } else if (!/\borganization_id uuid\b/.test(table!)) unsupported.push(name);
    }
    // 0052 introduces a child scoped through proformas. 0100 introduces a shared
    // endpoint with text keys. The historical cleanup must reject both shapes.
    // 0217/0219 add private children scoped by account, evidence, statement or invoice.
    // 0220 scopes MCP records through org instead of organization_id.
    // 0231 links each private PDF review to a statement or one exact statement version.
    // 0234 scopes the OAuth record through its private MCP access.
    // Reject them in historical cleanup and assert their actual ownership edges.
    expect(unsupported.sort()).toEqual([
      "aeropuertos", "banco_aplicaciones", "banco_originales", "banco_pdf_decisiones",
      "banco_pdf_fuentes", "banco_revision", "banco_versiones",
      "invoice_expediente", "mcp_accesos", "mcp_oauth_accesos", "mcp_solicitudes", "proforma_email_intentos",
    ]);
    for (const [child, parent, key] of [
      ["banco_aplicaciones", "banco_evidencias", "evidencia_id"],
      ["banco_originales", "cuentas_bancarias", "cuenta_id"],
      ["banco_pdf_fuentes", "banco_estados", "estado_id"],
      ["banco_revision", "banco_evidencias", "evidencia_id"],
      ["banco_versiones", "banco_estados", "estado_id"],
      ["invoice_expediente", "proveedor_facturas", "factura_id"],
      ["mcp_accesos", "organizations", "org"],
      ["mcp_oauth_accesos", "mcp_accesos", "acceso"],
      ["mcp_solicitudes", "organizations", "org"],
      ["mcp_solicitudes", "mcp_accesos", "acceso"],
      ["mcp_solicitudes", "cuentas_bancarias", "cuenta"],
    ]) {
      expect(edges).toContainEqual(expect.objectContaining({ child, parent, childKeys: [key], parentKeys: ["id"] }));
    }
    expect(edges.filter((edge) => edge.child === "banco_pdf_decisiones")).toEqual([
      expect.objectContaining({ parent: "banco_versiones", childKeys: ["estado_id", "version"],
        parentKeys: ["estado_id", "version"], action: "" }),
    ]);
    expect(edges).toContainEqual(expect.objectContaining({
      child: "banco_expedientes_cobro", parent: "banco_versiones", childKeys: ["estado_id", "version"],
      parentKeys: ["estado_id", "version"], action: "",
    }));
    expect(edges).toContainEqual(expect.objectContaining({
      child: "cxc_cotejo_externo", parent: "cxc_cfdi_externo", childKeys: ["organization_id", "documento"],
      parentKeys: ["organization_id", "id"], action: "",
    }));
    expect(edges.filter((edge) => edge.parent === "aeropuertos")).toEqual([
      expect.objectContaining({ child: "costeo_tarifas", childKeys: ["aeropuerto_destino"], parentKeys: ["iata"] }),
      expect.objectContaining({ child: "costeo_tarifas", childKeys: ["aeropuerto_origen"], parentKeys: ["iata"] }),
    ]);
    expect(edges).toContainEqual(expect.objectContaining({
      child: "proforma_email_intentos", childKeys: ["proforma_id"], parent: "proformas", parentKeys: ["id"],
    }));
    const shapeGate = sql.slice(sql.indexOf("-- Repeat shape checks under locks"), sql.indexOf("-- Repeat shape checks under locks") + 1800);
    expect(shapeGate).toContain("v_relation.oid = ANY(v_scoped)");
    expect(shapeGate).toContain("a.attname = 'organization_id'");
    expect(shapeGate).toContain("a.atttypid = 'uuid'::regtype AND NOT a.attisdropped");
    expect(shapeGate).toContain("LC_SEED_DEMO_TENANT_UNSAFE: forma de tabla no soportada");
    // The current release is stricter still: it stops unconditionally before
    // reaching the historical graph or any business write.
    const current = extractDumpFunction(baseline, "public.seed_demo_organization_guarded").body;
    const stop = current.indexOf("RAISE EXCEPTION 'LC_SEED_DEMO_CONSERVACION_PENDIENTE");
    expect(stop).toBeGreaterThan(0);
    expect(stop).toBeLessThan(current.indexOf("PERFORM pg_advisory_xact_lock"));
    expect(current.slice(0, stop)).not.toMatch(/(?:UPDATE|DELETE FROM|INSERT INTO|TRUNCATE)\s+public\./);
    for (const edge of edges.filter((edge) => graph.has(edge.child) && graph.has(edge.parent))) {
      expect(globals.has(edge.child), `global child: ${edge.name}`).toBe(false);
      for (const [table, keys] of [[edge.child, edge.childKeys], [edge.parent, edge.parentKeys]] as const) {
        for (const key of keys) {
          const hash = (table === "banco_evidencias" && key === "origen")
            || (["banco_originales", "banco_estados"].includes(table) && key === "digest");
          const version = ["banco_pdf_decisiones", "banco_expedientes_cobro"].includes(edge.child)
            && edge.parent === "banco_versiones" && key === "version";
          const type = version ? "integer" : edge.parent === "aeropuertos" || hash ? "text" : "uuid";
          expect(tables.get(table), `${edge.name}: ${key}`).toMatch(new RegExp(`\\b${key} ${type}\\b`));
        }
      }
    }
  });
  it("includes actual incoming cascade/SET NULL and outgoing rollup-parent paths", () => {
    for (const name of ["agente_users_agente_id_fkey", "costeo_tarifas_reemplazada_por_fkey", "anticipos_aplicaciones_anticipo_id_fkey"]) {
      const edge = edges.find((edge) => edge.name === name)!;
      expect(edge, name).toBeDefined();
      expect(graph.has(edge.child) && graph.has(edge.parent)).toBe(true);
    }
    expect(sql).toContain("fk.conrelid = g.relid OR fk.confrelid = g.relid");
    expect(sql).toContain("p.organization_id = $1 AND c.organization_id IS DISTINCT FROM $1");
    expect(sql).toContain("c.organization_id = $1 AND p.organization_id IS DISTINCT FROM $1");
    expect(sql).not.toMatch(/fk\.confdeltype\s*=|fk\.convalidated\s*=/);
  });
  it("re-resolves every static root and shared endpoint name after locking", () => {
    const recheck = sql.split("IF v_roots IS DISTINCT FROM ARRAY[")[1];
    expect(recheck).toBeDefined();
    const checkedRoots = [...recheck.split("]", 1)[0].matchAll(/to_regclass\('public\.(\w+)'\)/g)].map((m) => m[1]);
    expect(checkedRoots).toEqual(roots);
    const checkedGlobals = recheck.split("OR v_globals IS DISTINCT FROM array_remove(ARRAY[")[1].split("], NULL::oid)", 1)[0];
    expect(checkedGlobals).toBe(globalBlock);
    expect(sql.indexOf("IF v_roots IS DISTINCT FROM ARRAY[")).toBeGreaterThan(sql.indexOf("LOCK TABLE ONLY"));
  });
  it("has fail-closed snapshot, lock, identity, schema and operator gates", () => {
    expect(sql).toContain("current_setting('transaction_isolation') <> 'read committed'");
    expect(sql).toContain("IN SHARE ROW EXCLUSIVE MODE NOWAIT");
    expect(sql).toContain("WHERE c.oid = ANY(v_graph) ORDER BY c.oid");
    expect(sql).toContain("l.relation = v_relation.oid");
    expect(sql).toContain("l.mode = 'ShareRowExclusiveLock' AND l.granted");
    expect(sql.match(/jsonb_agg\(to_jsonb\(fk\) ORDER BY fk.oid\)/g)).toHaveLength(2);
    expect(sql).toContain("v_after IS DISTINCT FROM v_graph");
    expect(sql).toContain("i.inhrelid = v_relation.oid OR i.inhparent = v_relation.oid");
    expect(sql).toContain("v_relation.relkind <> 'r'");
    expect(sql).toContain("'pg_catalog.=(uuid,uuid)'::regoperator::oid");
    expect(sql).toContain("WITH ORDINALITY AS keys(child_att, parent_att, ord)");
    expect(sql).toContain("fk.conrelid = ANY(v_globals)");
    expect(sql).toContain("LC_SEED_DEMO_TENANT_UNSAFE");
  });
  it("adds only function-local unfiltered-read configuration and retains service-role-only ACL", () => {
    expect(sql).toContain("p_skip_ms bigint DEFAULT 600000");
    expect(sql).toContain("SECURITY DEFINER\n SET search_path TO 'public'\n SET row_security TO 'off'");
    expect(sql).not.toMatch(/set_config|ALTER\s+(?:ROLE|TABLE)|DISABLE\s+TRIGGER|BYPASSRLS|OWNER TO/i);
    const grants = (text: string) => text.match(/(?:REVOKE ALL|GRANT EXECUTE) ON FUNCTION public\.seed_demo_organization_guarded\(bigint\)[^;]+;/g);
    expect(grants(sql)).toEqual(grants(read("supabase/migrations/20261013204000_replay_demo_seed_limpia_agentes.sql")));
    expect(extractDumpFunction(read("supabase/schema/security/seed_demo_organization_guarded.sql"), "public.seed_demo_organization_guarded").body).toBe(extractDumpFunction(read("supabase/migrations/20261015050000_disable_demo_reseed.sql"), "public.seed_demo_organization_guarded").body);
    expect(extractDumpFunction(baseline, "public.seed_demo_organization_guarded").header)
      .toContain("SET row_security TO 'off'");
  });
});
