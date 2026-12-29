import { z } from "npm:zod@4.6.7";
import { type AuthContext, authorizeOrgRole, ROLES_COBRANZA_FISCAL } from "../_shared/auth.ts";

const maximo = 5;
const patronFolio = /^([A-Za-z]{1,25})-?([1-9]\d{0,9})$/;
const solicitud = z.strictObject({
  sustitucion: z.literal("buscar_sustituto"),
  organization_id: z.guid().toLowerCase(),
  termino: z.string().trim().pipe(z.union([
    z.guid().toUpperCase(),
    z.string().refine(s => {
      const partes = patronFolio.exec(s);
      return !!partes && Number(partes[2]) <= 2147483647;
    }).transform(s => s.replace("-", "").toUpperCase()),
  ])),
});
const proveedor = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const registro = z.object({
  pago_id: z.guid(), organization_id: z.guid(), original: z.guid().toUpperCase(), sustituto: z.guid().toUpperCase(),
  proveedor_original: proveedor, proveedor_nuevo: proveedor, fase: z.enum(["emitido", "cancelando", "rechazada"]),
  serie: z.string().max(25).nullable(), folio: z.int().positive(),
}).refine(r => r.original !== r.sustituto && r.proveedor_original !== r.proveedor_nuevo);
const visible = z.object({
  id: z.guid(), organization_id: z.guid(), uuid_rep: z.guid().toUpperCase(), facturapi_rep_id: proveedor,
  factura: z.object({ id: z.guid(), organization_id: z.guid(), numero: z.string().trim().min(1) }),
});
type Acceso = Pick<AuthContext, "userId" | "adminClient" | "anonClient">;
type Json = (data: unknown, status?: number) => Response;
type Criterio = z.infer<typeof solicitud>;

async function pagosVisibles(anonClient: Acceso["anonClient"], organization_id: string, ids: string[]) {
  const pagos = await anonClient.from("pagos_factura")
    .select("id,organization_id,uuid_rep,facturapi_rep_id,factura:facturas!inner(id,organization_id,numero)", { count: "exact" })
    .in("id", ids).eq("organization_id", organization_id).is("deleted_at", null)
    .eq("estado_rep", "Timbrado").eq("rep_cancellation_status", "none").is("rep_cancelado_en", null)
    .eq("factura.organization_id", organization_id).is("factura.deleted_at", null).limit(maximo);
  if (pagos.error || !pagos.data || pagos.count !== pagos.data.length) return null;
  const visibles = new Map(z.array(visible).parse(pagos.data).map(p => [p.id, p]));
  if (visibles.size !== pagos.count || [...visibles.keys()].some(id => !ids.includes(id))) return null;
  return visibles;
}

function cotejar(criterio: Criterio, registros: z.infer<typeof registro>[], visibles: Map<string, z.infer<typeof visible>>) {
  const { organization_id, termino } = criterio;
  const porFolio = patronFolio.test(termino);
  const coincidencias = [];
  for (const r of registros) {
    const p = visibles.get(r.pago_id);
    if (!p) continue;
    const folio = (r.serie ?? "").toUpperCase() + r.folio;
    if (r.organization_id !== organization_id || p.organization_id !== organization_id ||
      p.factura.organization_id !== organization_id || r.original !== p.uuid_rep ||
      r.proveedor_original !== p.facturapi_rep_id || (porFolio ? folio : r.sustituto) !== termino) return null;
    coincidencias.push({
      pago_id: p.id, factura_id: p.factura.id, factura_numero: p.factura.numero,
      folio, original: r.original, sustituto: r.sustituto, fase: r.fase,
    });
  }
  return coincidencias;
}

// La bitácora no es legible con el JWT. Buscar únicamente la clave exacta en la
// organización activa y comprobar el acceso al cobro y la factura antes de revelar cualquier dato.
export async function buscarSustituto(auth: Acceso, body: unknown, json: Json) {
  const entrada = solicitud.safeParse(body);
  if (!entrada.success) return json({ error: "buscar_sustituto_invalido" }, 400);
  const { organization_id, termino } = entrada.data;
  const { anonClient, adminClient, userId } = auth;
  const fallo = () => json({ error: "buscar_sustituto", message: "No se pudo comprobar el REP sustituto." }, 503);
  try {
    const scope = await anonClient.rpc("org_scope");
    if (scope.error) return fallo();
    if (scope.data !== organization_id || !await authorizeOrgRole(adminClient, userId, organization_id, ROLES_COBRANZA_FISCAL)) {
      return json({ error: "forbidden" }, 403);
    }
    const folioBuscado = patronFolio.exec(termino);
    const base = adminClient.from("sustituciones_rep")
      .select("pago_id,organization_id,original,sustituto,proveedor_original,proveedor_nuevo,fase,serie,folio", { count: "exact" })
      .eq("organization_id", organization_id).in("fase", ["emitido", "cancelando", "rechazada"])
      .not("timbrado", "is", null).is("cerrado", null).limit(maximo);
    const { data, error, count } = await (folioBuscado
      ? base.ilike("serie", folioBuscado[1]).eq("folio", Number(folioBuscado[2]))
      : base.eq("sustituto", termino));
    if (error || !data || count == null) return fallo();
    if (count > maximo) return json({ error: "buscar_sustituto_ambiguo", message: "Usa el UUID completo del sustituto." }, 409);
    if (count !== data.length) return fallo();
    if (!count) return json({ organization_id, termino, coincidencias: [] });
    const registros = z.array(registro).parse(data);
    const ids = registros.map(r => r.pago_id);
    if (new Set(ids).size !== count) return fallo();
    const visibles = await pagosVisibles(anonClient, organization_id, ids);
    const coincidencias = visibles && cotejar(entrada.data, registros, visibles);
    if (!coincidencias) return fallo();
    return json({ organization_id, termino, coincidencias });
  } catch {
    return fallo();
  }
}
