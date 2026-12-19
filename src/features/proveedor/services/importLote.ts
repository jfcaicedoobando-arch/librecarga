/**
 * Importación masiva de proveedores por lotes (N-05, QA r2).
 *
 * Un `insert` con arreglo por lote de 200 (5 viajes por cada 1000 filas en vez
 * de 1000). Si el lote choca con el índice único de RFC (23505) se reintenta
 * fila por fila para conservar el mensaje de duplicado con el proveedor
 * existente (`ProveedorDuplicadoError`) y no perder las filas buenas.
 *
 * Defecto 4: los proveedores que ya existen (por RFC o razón social) se omiten
 * ANTES de escribir, así reintentar el mismo archivo tras un corte parcial no
 * duplica altas y el conteo final refleja lo realmente creado.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { normalizarRazonSocial } from "@/lib/text/razonSocial";
import { IMPORT_LOTE_TAMANO } from "@/lib/csv/importLimits";
import {
  claveImport,
  enTrozos,
  separarDuplicados,
  type ResultadoImportLote,
} from "@/lib/csv/dedupeImportLote";
import { getErrorMessage } from "@/lib/errors";
import { RFC_GENERICOS_SAT } from "./duplicadoRfc";
import { insertProveedor } from "./proveedoresCrud";

type Proveedor = Tables<"proveedores">;

function esRfcGenericoProveedor(rfc?: string | null): boolean {
  const norm = (rfc ?? "").trim().toUpperCase();
  return (RFC_GENERICOS_SAT as readonly string[]).includes(norm);
}

function claveProveedor(nombre: string, rfc?: string | null): string {
  return claveImport(nombre, esRfcGenericoProveedor(rfc) ? null : rfc);
}

async function clavesExistentes(
  proveedores: readonly TablesInsert<"proveedores">[],
  organizationId: string,
): Promise<Set<string>> {
  const claves = new Set<string>();
  const rfcs = [
    ...new Set(
      proveedores
        .map((p) => (p.rfc ?? "").trim().toUpperCase())
        .filter((r) => r !== "" && !esRfcGenericoProveedor(r)),
    ),
  ];
  const nombres = [
    ...new Set(proveedores.map((p) => normalizarRazonSocial(p.nombre))),
  ];
  const aplicarOrg = <T extends { eq: (col: "organization_id", val: string) => T }>(query: T): T =>
    organizationId ? query.eq("organization_id", organizationId) : query;
  for (const trozo of enTrozos(rfcs)) {
    const { data, error } = await aplicarOrg(
      supabase
        .from("proveedores")
        .select("nombre, rfc")
        .is("deleted_at", null),
    ).in("rfc", trozo);
    if (error) throw new Error(getErrorMessage(error));
    for (const r of data ?? []) claves.add(claveProveedor(r.nombre, r.rfc));
  }
  for (const trozo of enTrozos(nombres)) {
    const { data, error } = await aplicarOrg(
      supabase
        .from("proveedores")
        .select("nombre, rfc")
        .is("deleted_at", null),
    ).in("nombre", trozo);
    if (error) throw new Error(getErrorMessage(error));
    for (const r of data ?? []) {
      claves.add(claveProveedor(r.nombre, r.rfc));
      claves.add(claveImport(r.nombre, null));
    }
  }
  return claves;
}

async function insertarLote(
  lote: TablesInsert<"proveedores">[],
  yaInsertados: number,
  total: number,
  confirmarAltas: (altas: Proveedor[]) => void,
): Promise<void> {
  const { data, error } = await supabase.from("proveedores").insert(lote).select();
  if (!error) {
    confirmarAltas(data ?? []);
    return;
  }
  // 23505 = unique_violation (proveedores_org_rfc_unique): reintento fila a fila
  // para que el error identifique al proveedor duplicado.
  if ((error as { code?: string }).code === "23505") {
    // Cada alta queda confirmada antes de intentar la siguiente. Si ésta
    // falla, el progreso previo se conserva y el error original se propaga.
    for (const p of lote) confirmarAltas([await insertProveedor(p)]);
    return;
  }
  throw new Error(
    `Se importaron ${yaInsertados} de ${total} proveedores; el siguiente lote falló: ${getErrorMessage(error)}`,
  );
}

export async function insertProveedoresLote(
  proveedores: TablesInsert<"proveedores">[],
  onProgreso?: (insertados: number) => void,
): Promise<ResultadoImportLote<Proveedor>> {
  const normalizados = proveedores.map((p) => ({
    ...p,
    nombre: normalizarRazonSocial(p.nombre),
  }));
  const porOrg = new Map<string, TablesInsert<"proveedores">[]>();
  for (const p of normalizados) {
    const orgId = p.organization_id ?? "";
    const grupo = porOrg.get(orgId) ?? [];
    grupo.push(p);
    porOrg.set(orgId, grupo);
  }
  const unicos: TablesInsert<"proveedores">[] = [];
  let omitidos = 0;
  for (const [orgId, grupo] of porOrg) {
    const existentes = await clavesExistentes(grupo, orgId);
    const res = separarDuplicados(grupo, (p) => claveProveedor(p.nombre, p.rfc), existentes);
    unicos.push(...res.unicos);
    omitidos += res.omitidos.length;
  }

  const creados: Proveedor[] = [];
  const confirmarAltas = (altas: Proveedor[]): void => {
    creados.push(...altas);
    onProgreso?.(creados.length);
  };
  for (let i = 0; i < unicos.length; i += IMPORT_LOTE_TAMANO) {
    const lote = unicos.slice(i, i + IMPORT_LOTE_TAMANO);
    await insertarLote(lote, creados.length, unicos.length, confirmarAltas);
  }
  return { creados, omitidos };
}
