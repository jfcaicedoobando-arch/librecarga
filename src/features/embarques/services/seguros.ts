/**
 * Bloque R — Seguros de carga por embarque.
 * CRUD contra `public.seguros_embarque`. RLS aísla por organización.
 */
import { supabase } from "@/integrations/supabase/client";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { run, unwrap, unwrapOr } from "@/lib/supabase/response";
import { registrarBitacoraEmbarque } from "./bitacoraEmbarques";
import type { Moneda } from "@/types/db";

export {
  fetchFacturasSeguroElegibles,
  type FacturaSeguroElegible,
  type FacturasSeguroCursor,
  type FacturasSeguroPage,
  type FacturasSeguroRequest,
} from "./seguros.selector";

export type MonedaSeguro = Moneda;

export interface SeguroEmbarque {
  id: string;
  embarque_id: string;
  organization_id: string;
  aseguradora: string;
  numero_poliza: string;
  certificado_url: string | null;
  cobertura_descripcion: string | null;
  suma_asegurada: number;
  deducible: number;
  prima: number;
  moneda: MonedaSeguro;
  vigencia_desde: string;
  vigencia_hasta: string;
  contacto: string | null;
  notas: string | null;
  /** Factura de proveedor que documenta la prima (hallazgo 148). Opcional. */
  proveedor_factura_id: string | null;
  created_at: string;
  updated_at: string;
}

export type SeguroEmbarqueInput = Omit<
  SeguroEmbarque,
  "id" | "created_at" | "updated_at" | "organization_id"
> & { organization_id?: string };

const COLUMNS =
  "id, embarque_id, organization_id, aseguradora, numero_poliza, certificado_url, cobertura_descripcion, suma_asegurada, deducible, prima, moneda, vigencia_desde, vigencia_hasta, contacto, notas, proveedor_factura_id, created_at, updated_at";

function normalizarMonedaSeguro(value: string): MonedaSeguro {
  if (value === "USD" || value === "MXN" || value === "EUR") return value;
  throw new Error(`Moneda de seguro no soportada: ${value}`);
}

export async function fetchSegurosEmbarque(embarqueId: string): Promise<SeguroEmbarque[]> {
  const data = await unwrap(
    supabase
      .from("seguros_embarque")
      .select(COLUMNS)
      .eq("embarque_id", embarqueId)
      .is("deleted_at", null)
      .order("vigencia_desde", { ascending: false }),
  );
  return (data ?? []).map((row) => ({
    ...row,
    moneda: normalizarMonedaSeguro(row.moneda),
  }));
}

export async function createSeguroEmbarque(input: SeguroEmbarqueInput): Promise<SeguroEmbarque> {
  const scope = captureAuthOperationScope();
  // Una organización explícita también exige comprobar el padre vivo.
  const emb = await unwrap(
    supabase.from("embarques").select("organization_id")
      .eq("id", input.embarque_id).is("deleted_at", null).maybeSingle(),
  );
  scope.assertCurrent();
  if (!emb?.organization_id) throw new Error("Embarque sin organización");
  const orgId = emb.organization_id;
  if ((input.organization_id && input.organization_id !== orgId)
      || (scope.organizationId && scope.organizationId !== orgId)) {
    throw Object.assign(new Error("La organización del seguro no coincide con la del embarque o la organización activa."), { code: "ORG_MISMATCH" });
  }

  const data = await unwrap(
    supabase
      .from("seguros_embarque")
      .insert({ ...input, organization_id: orgId })
      .select(COLUMNS)
      .single(),
  );
  // SAFE-CAST: COLUMNS lista explícita mapea 1:1 a SeguroEmbarque.
  const seguro = data as unknown as SeguroEmbarque;
  // El INSERT ya fue confirmado: no simular un aborto ni registrar con otra sesión.
  if (!scope.isCurrent()) return seguro;
  await registrarBitacoraEmbarque({
    organizationId: orgId,
    authScope: scope,
    accion: "Creó seguro de embarque",
    entidadId: input.embarque_id,
    detalles: { seguroId: seguro.id, aseguradora: input.aseguradora, numeroPoliza: input.numero_poliza, sumaAseguradaUsd: input.suma_asegurada },
  });
  return seguro;
}

export async function updateSeguroEmbarque(
  id: string,
  patch: Partial<SeguroEmbarqueInput>,
): Promise<void> {
  await run(supabase.from("seguros_embarque").update(patch).eq("id", id).is("deleted_at", null));
  await registrarBitacoraEmbarque({
    accion: "Actualizó seguro de embarque",
    entidadId: patch.embarque_id,
    detalles: { seguroId: id, cambios: patch },
  });
}

export async function deleteSeguroEmbarque(id: string, embarqueId?: string): Promise<void> {
  let targetEmbarqueId = embarqueId;
  if (!targetEmbarqueId) {
    const fila = await unwrapOr(
      supabase.from("seguros_embarque").select("embarque_id").eq("id", id).is("deleted_at", null).maybeSingle(),
      null,
    );
    targetEmbarqueId = fila?.embarque_id ?? undefined;
  }
  await run(
    supabase
      .from("seguros_embarque")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .is("deleted_at", null),
  );
  await registrarBitacoraEmbarque({
    accion: "Eliminó seguro de embarque",
    entidadId: targetEmbarqueId,
    detalles: { seguroId: id },
  });
}
