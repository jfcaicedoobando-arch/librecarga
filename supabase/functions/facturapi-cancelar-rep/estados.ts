import { z } from "npm:zod@4.6.7";
import { type AuthContext, authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";

const solicitud = z.strictObject({
  sustitucion: z.literal("estados"), organization_id: z.guid().toLowerCase(), factura_id: z.guid().toLowerCase(),
});
const abiertas = ["emitiendo", "emitido", "cancelando", "rechazada"] as const;
const fila = z.object({
  pago_id: z.guid(), original: z.guid().toUpperCase(), sustituto: z.guid().toUpperCase().nullable(), fase: z.enum(abiertas),
  proveedor_original: z.string().min(1), serie: z.string().nullable(), folio: z.int().positive().nullable(),
  pago: z.object({ uuid_rep: z.guid().toUpperCase(), facturapi_rep_id: z.string() }),
}).refine(r => r.original === r.pago.uuid_rep && r.proveedor_original === r.pago.facturapi_rep_id);

type Acceso = Pick<AuthContext, "userId" | "adminClient" | "anonClient">;
type Json = (data: unknown, status?: number) => Response;

// Lectura del historial de pagos. La acción "consultar" puede avanzar el proceso
// de sustitución, así que nunca debe ejecutarse al abrir una factura.
export async function estadosRep(auth: Acceso, body: unknown, json: Json) {
  const entrada = solicitud.safeParse(body);
  if (!entrada.success) return json({ error: "estados_rep_invalidos" }, 400);
  const { organization_id, factura_id } = entrada.data;
  const { anonClient, adminClient, userId } = auth;
  const fallo = () => json({ error: "estados_rep", message: "No se pudieron consultar las sustituciones del REP." }, 503);
  try {
    const scope = await anonClient.rpc("org_scope");
    if (scope.error) return fallo();
    if (scope.data !== organization_id || !await authorizeOrgRole(adminClient, userId, organization_id, ROLES_COBRANZA_FISCAL)) {
      return json({ error: "forbidden" }, 403);
    }
    const factura = await anonClient.from("facturas").select("id").eq("id", factura_id)
      .eq("organization_id", organization_id).is("deleted_at", null).maybeSingle();
    if (factura.error) return fallo();
    if (!factura.data) return json({ error: "factura_not_found" }, 404);

    // La bitácora es privada. Solo tras verificar la factura con el JWT, leer
    // sus sustituciones abiertas en bloque y cotejar el REP que sigue en cada pago.
    const { data, count, error } = await adminClient.from("sustituciones_rep")
      .select("pago_id,original,sustituto,fase,serie,folio,proveedor_original,pago:pagos_factura!inner(uuid_rep,facturapi_rep_id)",
        { count: "exact" })
      .eq("organization_id", organization_id).in("fase", abiertas)
      .eq("pago.organization_id", organization_id).eq("pago.factura_id", factura_id)
      .eq("pago.estado_rep", "Timbrado").eq("pago.rep_cancellation_status", "none")
      .is("pago.rep_cancelado_en", null).is("pago.deleted_at", null);
    if (error || !data || count !== data.length) return fallo();
    const estados = z.array(fila).parse(data).map(({ pago_id, original, sustituto, fase, serie, folio }) => ({
      pago_id, original, sustituto: fase === "emitiendo" ? null : sustituto, fase,
      folio: fase === "emitiendo" || folio == null ? null : (serie ?? "") + folio,
    }));
    return json({ organization_id, factura_id, estados });
  } catch {
    return fallo();
  }
}
