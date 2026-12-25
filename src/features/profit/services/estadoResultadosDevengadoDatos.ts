/** Lectura y cálculo compartidos por el EERR devengado mensual y anual. */
import { supabase } from "@/integrations/supabase/client";
import { unwrapOr } from "@/lib/supabase/response";
import { fetchInChunks } from "@/lib/supabase/chunkedIn";
import { tcConfiable } from "@/lib/financial/convertir";
import { FACTURA_ESTADOS_VIVOS } from "@/lib/domain/estadosFactura";
import { cargarDofDelPeriodo, resolverTcHistorico, type PublicacionDof } from "./estadoResultadosTc";
import {
  ingresosDeFacturas, ingresosDeNotas, costosDeProveedorFacturas, costosDeNotasProveedor,
  type VentasBucket, type CostosBucket,
} from "./estadoResultadosBuckets";
import type { ReferenciaDofER } from "../domain/valuacion";
import { buildEstadoResultados, type EmbarqueER } from "@/features/profit/domain/estadoResultados";
import type {
  FacturaRow, NotaCreditoRow, ProveedorFacturaRow, ProveedorNotaCreditoRow,
} from "@/lib/mappers/estadoResultadosRows";
import {
  fetchFacturasMes, fetchNotasCreditoMes, fetchProveedorFacturasMes, fetchProveedorNotasCreditoMes,
  loadEmbarqueIdsPorFacturaProveedor, loadEmbarquesPorExpedientes, loadEmbarquesPorIds,
} from "./estadoResultadosFetch";

interface DatosDevengados {
  facturas: FacturaRow[];
  ncs: NotaCreditoRow[];
  pfacts: ProveedorFacturaRow[];
  pncs: ProveedorNotaCreditoRow[];
  publicaciones: PublicacionDof[];
  embPorExp: Map<string, EmbarqueER>;
  embPorId: ReadonlyMap<string, EmbarqueER>;
  embPorFacturaProv: Map<string, string>;
  embarquesNc: Map<string, EmbarqueER>;
}

/** Resuelve el modo de las NC, incluidas las de facturas fuera del rango. */
async function embarquesDeNotas(
  ncs: NotaCreditoRow[], facturas: FacturaRow[], embPorExp: Map<string, EmbarqueER>,
  organizationId: string | null,
): Promise<Map<string, EmbarqueER>> {
  const out = new Map<string, EmbarqueER>();
  const idsNc = new Set(ncs.map((n) => n.factura_id).filter(Boolean));
  if (idsNc.size === 0) return out;
  const expPorFactura = new Map<string, string | null>();
  for (const f of facturas) {
    if (idsNc.has(f.id)) expPorFactura.set(f.id, f.expediente ?? null);
  }
  const faltantes = [...idsNc].filter((id) => !expPorFactura.has(id));
  const data = await fetchInChunks(faltantes, (ids) => unwrapOr(supabase.from("facturas")
    .select("id, expediente").in("id", ids)
    .in("estado", [...FACTURA_ESTADOS_VIVOS]).is("deleted_at", null), []));
  for (const row of data) expPorFactura.set(row.id, row.expediente ?? null);
  const expsFaltantes = Array.from(new Set(
    Array.from(expPorFactura.values()).filter(
      (e): e is string => typeof e === "string" && e.length > 0 && !embPorExp.has(e),
    ),
  ));
  const extra = await loadEmbarquesPorExpedientes(expsFaltantes, organizationId);
  for (const [facturaId, exp] of expPorFactura) {
    if (!exp) continue;
    const emb = embPorExp.get(exp) ?? extra.get(exp);
    if (emb) out.set(facturaId, emb);
  }
  return out;
}

export async function cargarDatosDevengados(
  organizationId: string | null, desde: string, hasta: string,
): Promise<DatosDevengados> {
  const [facturas, ncs, pfacts, pncs] = await Promise.all([
    fetchFacturasMes(organizationId, desde, hasta),
    fetchNotasCreditoMes(organizationId, desde, hasta),
    fetchProveedorFacturasMes(organizationId, desde, hasta),
    fetchProveedorNotasCreditoMes(organizationId, desde, hasta),
  ]);
  const embPorFacturaProv = await loadEmbarqueIdsPorFacturaProveedor(
    Array.from(new Set(pncs.map((n) => n.proveedor_factura_id).filter(Boolean))),
  );
  const exps = Array.from(new Set(facturas.flatMap((f) => f.expediente ? [f.expediente] : [])));
  const embIds = Array.from(new Set([
    ...pfacts.flatMap((f) => f.embarque_id ? [f.embarque_id] : []), ...embPorFacturaProv.values(),
  ]));
  const requiereDof = [...facturas, ...ncs, ...pncs].some(f => f.moneda !== "MXN" && tcConfiable(f.tipo_cambio) === null)
    || pfacts.some(f => f.moneda !== "MXN" && tcConfiable(f.tipo_cambio_usd) === null);
  const [embPorExp, embarques, publicaciones] = await Promise.all([
    loadEmbarquesPorExpedientes(exps, organizationId), loadEmbarquesPorIds(embIds),
    requiereDof ? cargarDofDelPeriodo(desde, hasta).catch(() => []) : [],
  ]);
  // Facturas y notas de los doce meses comparten la misma lectura por ID.
  const embPorId = new Map(embarques.map((embarque) => [embarque.id, embarque]));
  const embarquesNc = await embarquesDeNotas(ncs, facturas, embPorExp, organizationId);
  return { facturas, ncs, pfacts, pncs, publicaciones, embPorExp, embPorId, embPorFacturaProv, embarquesNc };
}

/** El mismo pivot aplica impuestos, NC, redondeo y conversión a ambos alcances. */
export function construirEstadoDevengado(datos: DatosDevengados) {
  const { facturas, ncs, pfacts, pncs, publicaciones, embPorExp, embPorId, embPorFacturaProv, embarquesNc } = datos;
  const referencias = new Map<string, ReferenciaDofER>();
  const tc = resolverTcHistorico(publicaciones, referencias);
  const ventas: VentasBucket = { embarques: [], ventas: [] };
  ingresosDeFacturas(facturas, embPorExp, ventas, tc);
  ingresosDeNotas(ncs, ventas, tc, embarquesNc);
  const costos: CostosBucket = { embarques: [], costos: [], gastosOperativos: [] };
  costosDeProveedorFacturas(pfacts, embPorId, costos, tc);
  costosDeNotasProveedor(pncs, embPorId, { embarquesPorFactura: embPorFacturaProv, facturasDelMes: pfacts }, costos, tc);
  const resultado = buildEstadoResultados(
    [...ventas.embarques, ...costos.embarques], ventas.ventas, costos.costos, costos.gastosOperativos,
  );
  if (referencias.size && resultado.valuacion) {
    resultado.valuacion.referencias_dof = [...referencias.values()].sort(
      (a, b) => a.fecha_registro.localeCompare(b.fecha_registro) || a.moneda.localeCompare(b.moneda),
    );
  }
  if (costos.notasSinBase?.length) resultado.notas_proveedor_sin_base = costos.notasSinBase;
  return resultado;
}
