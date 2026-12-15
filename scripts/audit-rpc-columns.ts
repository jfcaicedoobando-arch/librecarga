/**
 * audit:rpc-columns — Barrido automatizado que detecta referencias a columnas
 * inexistentes dentro de funciones (RPCs) y vistas del esquema `public`.
 *
 * Motivación:
 *   v13.319.2 — `crear_embarque_borrador_core` referenciaba `v_cot.puerto_origen`
 *     cuando `cotizaciones` sólo tiene `origen`.
 *   v13.319.3 — la misma RPC leía `p.nombre` / `p.unlocode` cuando `puertos`
 *     expone `name` / `code`.
 *
 * Cómo funciona:
 *   1. Descarga la definición de todas las funciones y vistas de `public`.
 *   2. Detecta declaraciones de alias en cláusulas FROM / JOIN
 *      (`FROM public.tabla t`, `JOIN otra AS o`, `cotizaciones v_cot`, etc.).
 *   3. Busca referencias `<alias>.<columna>` y las valida contra las columnas
 *      reales de la tabla en `information_schema.columns`.
 *   4. Reporta cada `alias.columna` que apunta a una columna inexistente.
 *
 * Uso:
 *   bun run audit:rpc-columns
 *   (requiere PG* env vars — las mismas que usa psql en Lovable Cloud).
 *
 * Exit codes: 0 = limpio, 1 = hallazgos, 2 = error de ejecución.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { definitionDigest, findingKey, matchesReview, parseReviewInventory, type Finding, type ReviewInventory, type SqlObject } from "./lib/rpcColumnsReview";

// ---------- Helpers psql ----------
// Devuelve filas como arrays de strings. La consulta DEBE producir texto ya
// codificado (usar to_jsonb o replace de tabs/newlines antes de retornar).
function psqlJson<T = unknown>(sql: string): T[] {
  // Envuelve la consulta para que devuelva un array JSON de una sola fila.
  const wrapped = `SELECT coalesce(jsonb_agg(t), '[]'::jsonb)::text FROM (${sql}) t`;
  const raw = execFileSync(
    "psql",
    ["-X", "-A", "-t", "-q", "-c", wrapped],
    { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );
  return JSON.parse(raw.trim()) as T[];
}

// ---------- 1. Cargar columnas reales por tabla ----------
type ColMap = Map<string, Set<string>>;

function loadColumns(): ColMap {
  const rows = psqlJson<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public'`,
  );
  const map: ColMap = new Map();
  for (const r of rows) {
    if (!map.has(r.table_name)) map.set(r.table_name, new Set());
    map.get(r.table_name)!.add(r.column_name);
  }
  return map;
}

// ---------- 2. Cargar definiciones de RPCs y vistas ----------
function loadFunctions(): SqlObject[] {
  const rows = psqlJson<{ name: string; body: string; signature: string }>(`
    SELECT p.proname AS name, pg_get_functiondef(p.oid) AS body,
           format('%I.%I(%s)', n.nspname, p.proname, pg_catalog.oidvectortypes(p.proargtypes)) AS signature
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prokind = 'f'
  `);
  return rows.map((r) => ({ kind: "function" as const, name: r.name, body: r.body ?? "", signature: r.signature }));
}

function loadViews(): SqlObject[] {
  const rows = psqlJson<{ name: string; body: string }>(`
    SELECT table_name AS name, view_definition AS body
      FROM information_schema.views
     WHERE table_schema = 'public'
  `);
  return rows.map((r) => ({ kind: "view" as const, name: r.name, body: r.body ?? "" }));
}

// ---------- 3. Extraer alias → tabla ----------
// Reconoce patrones:
//   FROM public.cotizaciones v_cot
//   FROM cotizaciones AS c
//   JOIN puertos p ON ...
//   , clientes cl
// Las subconsultas y CTE con expresiones complejas se tratan como fuentes opacas.
const RESERVED = new Set([
  "select","from","where","and","or","on","as","join","left","right","inner",
  "outer","full","cross","lateral","using","group","order","by","having","limit",
  "offset","when","then","else","end","case","not","null","is","in","exists",
  "with","returning","values","set","into","distinct","union","all","intersect",
  "except","true","false","asc","desc","for","update","of","share","key","primary",
  "foreign","references","check","default","constraint","if","loop","return","query",
  "declare","begin","perform","raise","exception","language","stable","volatile",
  "immutable","strict","security","definer","invoker","rows","column","table","view",
  "function","procedure","trigger","before","after","each","row","statement","execute",
  "record","alias","current_setting","coalesce","nullif","concat",
]);

// Un alias "opaco" es uno rebindeado dentro del cuerpo a un CTE o subquery.
// No podemos validar sus columnas estáticamente, así que se salta.
const OPAQUE = "__opaque__";

// Las CTE con proyección simple tienen columnas verificables. Sin este paso,
// reutilizar el alias de una tabla para una CTE ocultaría también sus errores.
function withProjections(body: string, catalog: ColMap): ColMap {
  const ctes = /(?:\bWITH|,)\s+([a-z_]\w*)\s+AS\s*(?:(?:NOT\s+)?MATERIALIZED\s*)?\(\s*SELECT\s+([a-z_]\w*(?:\s*,\s*[a-z_]\w*)*)\s+FROM\s+(?:public\.)?([a-z_]\w*)\b/gi;
  let tables = catalog;
  for (const [, name, projection, source] of body.matchAll(ctes)) {
    const columns = catalog.get(source.toLowerCase());
    if (!columns || tables.has(name.toLowerCase())) continue;
    if (tables === catalog) tables = new Map(catalog);
    const selected = projection.toLowerCase().split(/\s*,\s*/);
    tables.set(name.toLowerCase(), new Set(selected.filter(col => columns.has(col))));
  }
  return tables;
}

function extractAliases(body: string, tables: ColMap): Map<string, Set<string>> {
  // Un mismo alias puede reutilizarse dentro de la misma función para tablas
  // distintas o para un CTE. Guardamos TODAS las tablas candidatas; si el
  // alias también aparece bindeado a un no-table (CTE), lo marcamos opaco.
  const aliases = new Map<string, Set<string>>();
  // pg_get_viewdef puede envolver un JOIN en varios paréntesis.
  // Conserva los de las subconsultas para no confundir SELECT con una tabla.
  const clean = body.replace(/\b(FROM|JOIN)\s+(?:\(\s*)+(?!(?:SELECT|WITH|VALUES)\b)(?=[a-z_])/gi, "$1 ");

  const add = (alias: string, table: string) => {
    if (!aliases.has(alias)) aliases.set(alias, new Set());
    aliases.get(alias)!.add(table);
  };

  // En INTO v_uno, v_dos FROM ... la coma no debe consumir FROM como alias.
  const re = /\b(?:FROM|JOIN|,)\s+(?:public\.)?([a-z_][a-z0-9_]*)\s+(?:AS\s+)?(?!(?:FROM|JOIN)\b)([a-z_][a-z0-9_]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const source = m[1].toLowerCase();
    const alias = m[2].toLowerCase();
    if (RESERVED.has(alias)) continue;
    if (tables.has(source)) {
      add(alias, source);
    } else {
      // Es un CTE o derivada — degrada el alias a opaco.
      add(alias, OPAQUE);
    }
  }
  // v13.322.1 — Alias de subquery/derivada/LATERAL: `... ) p ON true`,
  // `... ) AS x`. Sus columnas se calculan en la subquery, así que NO son
  // validables contra el catálogo: se marcan opacas para evitar falsos
  // positivos (antes `LEFT JOIN LATERAL (...) p` colisionaba con la tabla
  // `proformas` aliaseada como `p` en otra parte del cuerpo).
  const reDerived = /\)\s*(?:AS\s+)?([a-z_][a-z0-9_]*)/gi;
  while ((m = reDerived.exec(clean)) !== null) {
    const alias = m[1].toLowerCase();
    if (RESERVED.has(alias)) continue;
    add(alias, OPAQUE);
  }
  // Tabla usada sin alias: su propio nombre es alias válido.
  const re2 = /\b(?:FROM|JOIN|,)\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi;
  while ((m = re2.exec(clean)) !== null) {
    const table = m[1].toLowerCase();
    if (tables.has(table)) add(table, table);
  }
  return aliases;
}

// ---------- 4. Buscar alias.columna ilegales ----------
const SYSTEM_COLS = new Set(["*", "ctid", "xmin", "xmax", "cmin", "cmax", "tableoid", "oid"]);

export function auditObject(obj: SqlObject, catalog: ColMap): Finding[] {
  const clean = obj.body.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const tables = withProjections(clean, catalog);
  const aliases = extractAliases(clean, tables);
  if (aliases.size === 0) return [];
  const found: Finding[] = [];
  const seen = new Set<string>();
  const refRe = /\b([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = refRe.exec(clean)) !== null) {
    const alias = m[1].toLowerCase();
    const column = m[2].toLowerCase();
    if (SYSTEM_COLS.has(column)) continue;
    const candidates = aliases.get(alias);
    if (!candidates) continue;
    if (candidates.has(OPAQUE)) continue;         // alias rebindeado a CTE/subquery → no validable
    // Válido si la columna existe en al menos UNA de las tablas candidatas.
    let existsSomewhere = false;
    for (const t of candidates) {
      if (tables.get(t)?.has(column)) { existsSomewhere = true; break; }
    }
    if (existsSomewhere) continue;
    const key = `${obj.kind}:${obj.name}:${alias}.${column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ kind: obj.kind, name: obj.name, alias, tables: [...candidates], column,
      signature: obj.signature, definition_sha256: definitionDigest(obj.body) });
  }
  return found;
}

// ---------- 5. Allow-list ----------
// Formato de cada entrada: "<kind>:<name>:<alias>.<column>".
// Preexistentes conocidos se listan en scripts/audit-rpc-columns-allowlist.json
// para no romper CI mientras se planea el fix.
function loadAllowlist(): ReviewInventory {
  const p = path.join(process.cwd(), "scripts/audit-rpc-columns-allowlist.json");
  if (!existsSync(p)) return { allow: [], reviewed: [] };
  return parseReviewInventory(JSON.parse(readFileSync(p, "utf8")));
}

// ---------- 6. Main ----------
async function main() {
  if (!process.env.PGHOST) {
    // R3TC-04: un guardrail que no puede ejecutarse en CI debe ser visible como
    // fallo, no como éxito silencioso. En local se conserva el SKIP.
    if (process.env.CI === "true") {
      console.error(
        "audit:rpc-columns — ERROR: PGHOST no está definido en CI. " +
          "El guardrail no puede ejecutarse sin BD; NO se permite omitirlo en silencio (R3TC-04).",
      );
      process.exit(1);
    }
    console.warn(
      "audit:rpc-columns — SKIP: PGHOST no está definido (sin acceso psql); auditoría omitida en local.",
    );
    process.exit(0);
  }
  const tables = loadColumns();
  const inventory = loadAllowlist();
  const allowed = new Set(inventory.allow);
  const objects = [...loadFunctions(), ...loadViews()];
  const raw: Finding[] = [];
  for (const obj of objects) raw.push(...auditObject(obj, tables));

  const knownPreexisting = raw.filter((f) => allowed.has(findingKey(f)));
  const reviewedFindings = raw.filter((f) => inventory.reviewed.some((review) => matchesReview(review, f, objects, tables)));
  const newFindings = raw.filter((f) => !allowed.has(findingKey(f)) && !reviewedFindings.includes(f));

  // Reporta entradas de allow-list que ya no producen hallazgo — hay que limpiarlas.
  const stillPresent = new Set(raw.map(findingKey));
  const stale = [...allowed].filter((k) => !stillPresent.has(k));
  const reviewDrift = inventory.reviewed.filter((review) => !raw.some((f) => matchesReview(review, f, objects, tables)));

  console.log(
    `audit:rpc-columns — ${objects.length} objetos escaneados. ` +
      `${knownPreexisting.length} preexistente(s) en allow-list, ` +
      `${reviewedFindings.length} referencia(s) legítima(s) verificadas, ${newFindings.length} nuevo(s), ` +
      `${stale.length} entrada(s) obsoleta(s), ${reviewDrift.length} revisión(es) con drift.`,
  );

  if (knownPreexisting.length > 0) {
    console.log("Preexistentes (permitidos temporalmente — arreglar y remover del allow-list):");
    for (const f of knownPreexisting) {
      console.log(`  · [${f.kind}] ${f.name}: ${f.alias}.${f.column}  (tablas: ${f.tables.join(", ")})`);
    }
  }

  if (stale.length > 0) {
    console.error("✗ Entradas del allow-list que ya no aplican (bórralas):");
    for (const k of stale) console.error(`  · ${k}`);
  }

  if (reviewDrift.length) {
    console.error("✗ Revisiones RPC ausentes o distintas de su firma, definición, dependencias o columnas verificadas:");
    for (const review of reviewDrift) console.error(`  · ${review.key}`);
  }

  if (newFindings.length === 0 && stale.length === 0 && reviewDrift.length === 0) {
    console.log("✓ Sin regresiones.");
    return;
  }

  if (newFindings.length > 0) {
    console.error(`✗ ${newFindings.length} referencia(s) NUEVAS a columnas inexistentes:`);
    for (const f of newFindings) {
      console.error(
        `  [${f.kind}] ${f.name}: ${f.alias}.${f.column}  → ninguna de {${f.tables.join(", ")}} tiene columna "${f.column}"`,
      );
    }
  }
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error("audit:rpc-columns falló:", e);
    process.exit(2);
  });
}
