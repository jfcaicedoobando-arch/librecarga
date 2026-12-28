import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { z } from "npm:zod@4.6.7";
import { correspondeAcuseRep } from "../_shared/acuseSustitucionRep.ts";

const solicitud = z.strictObject({
  sustitucion: z.literal("historial"), pago_id: z.guid(), uuid_actual: z.guid(), acuse: z.boolean().optional(),
});
const registro = z.object({
  original: z.guid(), sustituto: z.guid(), cerrado: z.string(), acuse: z.string().nullable(),
  version: z.literal(2).nullable(),
});
const valuacion = z.object({
  fecha: z.iso.date(), tipoCambio: z.number().positive(), totalMxn: z.number().positive(),
  iva: z.number().nonnegative(), ivaMxn: z.number().nonnegative(),
});
interface PagoAutorizado {
  id: string; organization_id: string; uuid_rep: string | null; estado_rep: string | null;
  rep_cancelado_uuid: string | null; rep_cancelado_en: string | null; facturapi_rep_id: string; rep_cancellation_status: string | null;
}
type Json = (data: unknown, status?: number) => Response;

function referencia(pago: PagoAutorizado, body: unknown) {
  const entrada = solicitud.safeParse(body);
  const vigente = pago.uuid_rep?.toUpperCase();
  if (!entrada.success || entrada.data.pago_id !== pago.id || !vigente || entrada.data.uuid_actual.toUpperCase() !== vigente
    || pago.estado_rep !== "Timbrado" || pago.rep_cancelado_en || pago.rep_cancellation_status === "accepted") return null;
  return { vigente, descargar: entrada.data.acuse === true };
}

async function leerAcuse(db: SupabaseClient, org: string, original: string, ruta: string | null) {
  if (ruta !== org + "/rep/" + original + "-acuse.xml") return null;
  const { data, error } = await db.storage.from("facturas").download(ruta);
  if (error || !data || !data.size || data.size > 2_000_000) return null;
  const xml = await data.text();
  return correspondeAcuseRep(xml, original) ? xml : null;
}

// Sólo la sustitución que produjo el UUID vigente. Nunca devolver las rutas,
// la referencia manual, el expediente bancario ni los datos internos del PAC.
export async function historialRep(db: SupabaseClient, pago: PagoAutorizado, body: unknown, json: Json) {
  const fallo = () => json({ error: "historial_rep", message: "Actualiza el cobro y revisa el REP vigente." }, 409);
  const actual = referencia(pago, body);
  if (!actual) return fallo();
  const { vigente, descargar } = actual;
  try {
    // Sólo proyectar las cifras autorizadas. La evidencia y los datos bancarios no salen de Postgres.
    const { data, error } = await db.from("sustituciones_rep")
      .select("original,sustituto,cerrado,acuse,version:fiscal->version,fecha:fiscal->calculo->fecha,tipoCambio:fiscal->calculo->tipoCambio,totalMxn:fiscal->calculo->totalMxn,iva:fiscal->calculo->iva,ivaMxn:fiscal->calculo->ivaMxn")
      .eq("organization_id", pago.organization_id)
      .eq("pago_id", pago.id).eq("sustituto", vigente).eq("proveedor_nuevo", pago.facturapi_rep_id)
      .eq("fase", "finalizada").maybeSingle();
    if (error) return fallo();
    if (!data) return json({ pago: pago.id, vigente, historial: null });
    const fila = registro.parse(data);
    const original = fila.original.toUpperCase();
    if (fila.sustituto.toUpperCase() !== vigente || original !== pago.rep_cancelado_uuid?.toUpperCase()) return fallo();
    const xml = await leerAcuse(db, pago.organization_id, original, fila.acuse).catch(() => null);
    return json({ pago: pago.id, vigente, historial: {
      original, cerrado: fila.cerrado, fiscal: fila.version === 2 ? valuacion.parse(data) : null, acuseVerificado: !!xml,
      ...(descargar && xml ? { xml } : {}),
    } });
  } catch {
    return fallo();
  }
}
