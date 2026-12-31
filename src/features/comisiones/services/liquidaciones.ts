/**
 * Servicio de liquidaciones de comisión: lista, RPC de generación, registro de pago.
 */
import Decimal from "decimal.js";
import { supabase } from "@/integrations/supabase/client";
import { unwrap, unwrapOr } from "@/lib/supabase/response";
import { assertNotTruncated } from "@/lib/supabase/assertNotTruncated";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";


import type { Tables } from "@/integrations/supabase/types";
import { registrarActividad } from "@/services/bitacora/registrar";
import { CAP_LISTA } from "@/constants/queryCaps";
import { ymMx } from "@/lib/date/mx";

export type LiquidacionRow = Omit<
  Tables<"liquidaciones_comision">,
  "cancelada_por" | "deleted_at" | "deleted_by"
>;

// v13.56.1 — Columnas explícitas (auditoría: evitar SELECT * en tablas financieras).
const LIQUIDACION_COLUMNS =
  "id, organization_id, vendedora_id, periodo, total_mxn, fecha_pago, metodo_pago, referencia, notas, estado, cancelada_at, motivo_cancelacion, creada_por, aprobada_at, aprobada_por, created_at, updated_at" as const;

/**
 * MNY: historial COMPLETO. Antes se pedía un solo `.limit(CAP_LISTA)` y con más
 * de 500 liquidaciones las antiguas desaparecían sin aviso; ahora se leen todas
 * las páginas (fail-visible si se alcanza el tope duro), igual que otros
 * listados financieros.
 */
export async function fetchLiquidaciones(): Promise<LiquidacionRow[]> {
  return leerTodasLasPaginas<LiquidacionRow>("comisiones.fetchLiquidaciones", (desde, hasta) =>
    supabase
      .from("liquidaciones_comision")
      .select(LIQUIDACION_COLUMNS).is("deleted_at", null)
      .order("periodo", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, hasta),
  );
}


export interface GenerarLiquidacionParams {
  vendedora_id: string;
  periodo: string;
  organization_id: string;
  /** BL-05: llave de idempotencia por intento de submit (evita liquidaciones duplicadas). */
  request_id?: string;
}

// Decisión: la generación/pago de liquidaciones de comisión se registra bajo
// el módulo `facturacion` (más cercano a movimientos financieros hacia
// vendedoras); la config de vendedora vive en `usuarios`/`embarques`.
export async function generarLiquidacion(p: GenerarLiquidacionParams): Promise<string> {
  const data = await unwrap(
    supabase.rpc("generar_liquidacion_comision", {
      p_vendedora_id: p.vendedora_id,
      p_periodo: p.periodo,
      p_organization_id: p.organization_id,
      p_request_id: p.request_id,
    }),
  );
  const id = data as string;
  await registrarActividad({
    modulo: "facturacion",
    accion: "generar_liquidacion_comision",
    entidadId: id,
    detalles: { vendedora_id: p.vendedora_id, periodo: p.periodo },
  });
  return id;
}

export interface RegistrarPagoLiquidacionParams {
  id: string;
  fecha_pago: string;
  metodo_pago: string;
  referencia: string;
  notas?: string;
}

/**
 * Ola 2 · O2.6 — el pago se registra por RPC (no por UPDATE directo): la RPC
 * toma `FOR UPDATE`, rechaza liquidaciones ya pagadas o canceladas y marca el
 * estado. Antes un doble clic reescribía la fecha de pago sin protesta.
 */
export async function registrarPagoLiquidacion(p: RegistrarPagoLiquidacionParams): Promise<void> {
  await unwrap(
    supabase.rpc("registrar_pago_liquidacion", {
      p_liquidacion_id: p.id,
      p_fecha_pago: p.fecha_pago,
      p_metodo_pago: p.metodo_pago,
      p_referencia: p.referencia,
      p_notas: p.notas ?? undefined,
    }),
  );
  await registrarActividad({
    modulo: "facturacion",
    accion: "registrar_pago_liquidacion_comision",
    entidadId: p.id,
    detalles: { fecha_pago: p.fecha_pago, metodo_pago: p.metodo_pago },
  });
}

/**
 * Aprobación previa al pago: sólo Gerencia o Administración. La RPC valida el
 * rol por membresía y deja su propia bitácora.
 */
export async function aprobarLiquidacion(id: string): Promise<void> {
  await unwrap(supabase.rpc("aprobar_liquidacion_comision", { p_liquidacion_id: id }));
}

export interface CancelarLiquidacionParams {
  id: string;
  motivo: string;
}

/**
 * Ola 2 · O2.6 — cancelar una liquidación no pagada regresa sus comisiones a
 * `Devengada` para que puedan re-liquidarse en el periodo correcto.
 */
export async function cancelarLiquidacion(p: CancelarLiquidacionParams): Promise<void> {
  await unwrap(
    supabase.rpc("cancelar_liquidacion_comision", {
      p_liquidacion_id: p.id,
      p_motivo: p.motivo,
    }),
  );
  await registrarActividad({
    modulo: "facturacion",
    accion: "cancelar_liquidacion_comision",
    entidadId: p.id,
    detalles: { motivo: p.motivo },
  });
}


/**
 * BL-7: total liquidado del mes tomado de `liquidaciones_comision.fecha_pago`
 * (fecha real del pago a la vendedora). Antes el KPI sumaba comisiones cuyo
 * `created_at` (fecha de devengo) caía en el mes, así que una comisión de mayo
 * pagada en junio nunca aparecía como liquidada en junio.
 */
export async function fetchLiquidadoMxnPorMes(periodo?: string, vendedoraId?: string): Promise<number> {
  const mes = periodo && /^\d{4}-\d{2}$/.test(periodo) ? periodo : ymMx();
  const [anio, m] = mes.split("-").map(Number);
  const desde = `${mes}-01`;
  const hasta = `${String(m === 12 ? anio + 1 : anio).padStart(4, "0")}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;

  let query = supabase
    .from("liquidaciones_comision")
    .select("total_mxn").is("deleted_at", null)
    .neq("estado", "Cancelada")
    .not("fecha_pago", "is", null)
    .gte("fecha_pago", desde)
    .lt("fecha_pago", hasta);
  if (vendedoraId) query = query.eq("vendedora_id", vendedoraId);
  const rows = await unwrapOr(query.limit(CAP_LISTA), []);

  // RN-BL-3: es un KPI de dinero; si PostgREST truncó, el total sería una
  // cifra muda más baja que la real. Mejor error visible que número falso.
  assertNotTruncated(rows, CAP_LISTA, "comisiones.fetchLiquidadoMxnPorMes");

  return rows
    .reduce((acc, r) => acc.plus(Number(r.total_mxn ?? 0)), new Decimal(0))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();
}
