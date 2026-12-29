import { supabase } from "@/integrations/supabase/client";
import { registrarActividad } from "@/services/bitacora/registrar";

import { detallesPagoRegistrado } from "./pagoProveedorBitacora";
import type {
  PagoProveedor,
  PagoProveedorConMov,
  RegistrarPagoProveedorInput,
} from "./pagosProveedorTypes";

export type { PagoProveedor, PagoProveedorConMov, RegistrarPagoProveedorInput };

const MOVIMIENTO_COLUMNS = "id, fecha, concepto, referencia, cargo, abono, estado_conciliacion, origen, hash_dedupe, deleted_at, cuentas_bancarias!bbva_movimientos_cuenta_bancaria_id_fkey(moneda)";
const PAGO_PROVEEDOR_COLUMNS = `
  id, organization_id, proveedor_factura_id, fecha_pago, monto, monto_en_moneda_factura, moneda, tipo_cambio_usd,
  diferencia_cambiaria_mxn, metodo_pago, referencia, cuenta_bancaria_id, notas, created_by,
  created_at, updated_at, deleted_at, deleted_by, es_ajuste, es_anticipo_aplicado, lote_id,
  bbva_movimientos!bbva_movimientos_pago_proveedor_id_fkey(${MOVIMIENTO_COLUMNS}),
  pagos_proveedor_lote!pagos_proveedor_lote_id_fkey(bbva_movimientos!bbva_movimientos_pago_proveedor_lote_id_fkey(${MOVIMIENTO_COLUMNS})),
  anticipos_aplicaciones!anticipos_aplicaciones_pago_proveedor_id_fkey(id, anticipo_id, deleted_at,
    anticipos_proveedor!anticipos_aplicaciones_anticipo_id_fkey(id, deleted_at, estado, moneda, metodo_pago,
      cuenta_bancaria_id, bbva_movimientos!bbva_movimientos_anticipo_proveedor_id_fkey(id, fecha, referencia, cargo, abono, deleted_at)))`;

export async function listarPagosProveedor(facturaId: string): Promise<PagoProveedorConMov[]> {
  const { data, error } = await supabase
    .from("pagos_proveedor")
    .select(PAGO_PROVEEDOR_COLUMNS)
    .eq("proveedor_factura_id", facturaId)
    .is("deleted_at", null)
    .order("fecha_pago", { ascending: false });
  if (error) throw error;
  // SAFE-CAST: embed inverso está validado por el FK bbva_movimientos_pago_proveedor_id_fkey.
  return (data ?? []) as unknown as PagoProveedorConMov[];
}

/**
 * Error tipado cuando la BD rechaza un pago porque la factura no está aprobada.
 * Se lanza tanto desde defensa temprana en el cliente como desde el mapeo del
 * error del trigger BD `trg_pago_requiere_aprobacion` (token
 * `LC_PAGO_SIN_APROBACION`).
 */
export class PagoRequiereAprobacionError extends Error {
  code = "LC_PAGO_SIN_APROBACION" as const;
  constructor(message = "La factura debe estar aprobada antes de registrar un pago.") {
    super(message);
    this.name = "PagoRequiereAprobacionError";
  }
}

function esErrorPagoSinAprobacion(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const rec = err as { message?: unknown };
  return typeof rec.message === "string" && rec.message.includes("LC_PAGO_SIN_APROBACION");
}

async function resolverOrgFactura(facturaId: string): Promise<string> {
  const { data: fact, error: errFact } = await supabase
    .from("proveedor_facturas")
    .select("organization_id, estado_aprobacion")
    .eq("id", facturaId)
    .is("deleted_at", null)
    .maybeSingle();
  if (errFact) throw errFact;
  if (!fact?.organization_id) {
    throw Object.assign(new Error("Factura de proveedor no encontrada."), { code: "NOT_FOUND" });
  }
  const { data: orgActualRow, error: errOrg } = await supabase.rpc("current_user_org_id");
  if (errOrg) throw errOrg;
  const orgActual = (orgActualRow as string | null) ?? null;
  if (orgActual && orgActual !== fact.organization_id) {
    throw Object.assign(new Error("ORG_MISMATCH"), { code: "ORG_MISMATCH" });
  }
  if (fact.estado_aprobacion !== "aprobada") {
    throw new PagoRequiereAprobacionError();
  }
  return fact.organization_id;
}
/**
 * MNY: la RPC deduplica por `p_client_request_id` sin comparar contenido. Si la
 * llave ya correspondía a OTRO pago, cerrar el diálogo como éxito ocultaría que
 * este pago nunca se guardó.
 */
function assertPagoCorresponde(
  pago: { proveedor_factura_id: string; fecha_pago: string; monto: number; moneda: string; deleted_at?: string | null } | null,
  input: RegistrarPagoProveedorInput,
): void {
  if (!pago || pago.deleted_at) {
    throw Object.assign(new Error("El pago registrado ya no está disponible o fue eliminado."), { code: "NOT_FOUND" });
  }
  const coincide =
    pago.proveedor_factura_id === input.proveedor_factura_id &&
    pago.fecha_pago === input.fecha_pago &&
    Number(pago.monto) === Number(input.monto) &&
    pago.moneda === input.moneda;
  if (!coincide) throw new Error(MSG_PAGO_LLAVE_REUSADA);
}

/** Mensaje único cuando la llave de idempotencia ya se usó con otro pago. */
export const MSG_PAGO_LLAVE_REUSADA =
  "Ese intento ya se guardó con datos distintos. Revisa los pagos de la factura antes de reintentar: este pago no se registró.";

export class PagoProveedorResultadoIncierto extends Error {
  constructor(cause?: unknown) {
    super("El resultado del pago aún es incierto. Reintenta confirmar el mismo intento.", { cause });
    this.name = "PagoProveedorResultadoIncierto";
  }
}

type ResultadoRegistroPago =
  | { estado: "registrado"; pago: PagoProveedor }
  | { estado: "detalle_pendiente"; pagoId: string };

async function leerPagoRegistrado(pagoId: string, organizationId: string) {
  try {
    return await supabase
      .from("pagos_proveedor")
      .select(
        "id, organization_id, proveedor_factura_id, fecha_pago, monto, moneda, tipo_cambio_usd, diferencia_cambiaria_mxn, metodo_pago, referencia, cuenta_bancaria_id, notas, created_by, created_at, updated_at, deleted_at, deleted_by",
      )
      .eq("id", pagoId)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .maybeSingle();
  } catch (error) {
    return { data: null, error };
  }
}

/**
 * v13.823.32: el pago y su movimiento bancario se graban en UNA transacción
 * (`registrar_pago_proveedor_atomico`). Antes se insertaba el pago y después el
 * movimiento: un fallo intermedio dejaba la factura pagada sin salida bancaria,
 * y el reintento con el mismo `client_request_id` devolvía 23505 como falso
 * fracaso. La RPC es idempotente: con la misma llave devuelve el pago ya creado
 * y le asegura (repara) su movimiento.
 */
async function confirmarRegistroPago(input: RegistrarPagoProveedorInput) {
  const tc = input.tipo_cambio_usd && input.tipo_cambio_usd > 0 ? input.tipo_cambio_usd : null;

  const respuesta = await supabase.rpc("registrar_pago_proveedor_atomico", {
    p_factura_id: input.proveedor_factura_id,
    p_fecha_pago: input.fecha_pago,
    p_monto: input.monto,
    p_moneda: input.moneda,
    p_metodo_pago: input.metodo_pago,
    p_referencia: input.referencia ?? "",
    p_cuenta_bancaria_id: input.cuenta_bancaria_id ?? undefined,
    p_notas: input.notas ?? "",
    p_tipo_cambio_usd: tc ?? undefined,
    p_diferencia_cambiaria_mxn: input.diferencia_cambiaria_mxn ?? undefined,
    p_client_request_id: input.client_request_id ?? undefined,
  }).then((result) => result, (cause: unknown) => {
    throw new PagoProveedorResultadoIncierto(cause);
  });
  const { data: res, error, status } = respuesta;
  if (error) {
    if (esErrorPagoSinAprobacion(error)) throw new PagoRequiereAprobacionError();
    if (status === 0 || (status >= 500 && !/^[A-Z0-9]{5}$/.test(error.code))) {
      throw new PagoProveedorResultadoIncierto(error);
    }
    throw error;
  }
  const resultado = (res ?? {}) as { pago_id?: string; movimiento_id?: string | null };
  if (!resultado.pago_id) throw new PagoProveedorResultadoIncierto();
  return { pagoId: resultado.pago_id, movimientoCreado: Boolean(resultado.movimiento_id) };
}

export async function registrarPagoProveedor(
  input: RegistrarPagoProveedorInput,
  _userId: string | null,
): Promise<ResultadoRegistroPago> {
  const organizationId = await resolverOrgFactura(input.proveedor_factura_id);
  const { pagoId, movimientoCreado } = await confirmarRegistroPago(input);
  const { data: pago, error: errPago } = await leerPagoRegistrado(pagoId, organizationId);
  if (errPago) return { estado: "detalle_pendiente", pagoId };
  assertPagoCorresponde(pago, input);

  await registrarActividad({
    modulo: "cxp",
    accion: "pagar",
    entidadId: input.proveedor_factura_id,
    detalles: detallesPagoRegistrado({
      pagoId,
      monto: input.monto,
      moneda: input.moneda,
      metodoPago: input.metodo_pago,
      referencia: input.referencia,
      cuentaBancariaId: input.cuenta_bancaria_id ?? null,
      tipoCambioUsd: input.tipo_cambio_usd,
      movimientoCreado,
    }),
  });
  return { estado: "registrado", pago: pago as PagoProveedor };
}
export { eliminarPagoProveedor } from "./pagoProveedorEliminar";



