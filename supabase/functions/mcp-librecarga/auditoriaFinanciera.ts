import { z } from "npm:zod@4.6.7";
import { clienteCotejo } from "./cotejoServidor.ts";
import type { Invoke } from "./handler.ts";
import type { Lector } from "./lecturas.ts";
import { falloCuota } from "./cuota.ts";
import { cantidad, cursor, fecha, folio, importe, linkBanco, linkCobro, moneda, paginacion } from "./paginas.ts";

type Datos = Record<string, unknown>;
const id = z.uuid();
const fiscalUuid = z.guid().refine(v => /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v))
  .transform(v => v.toUpperCase());
const referencia = z.string().regex(/^[a-z0-9-]{6,64}$/i);
const rfc = z.string().regex(/^[A-Z&Ñ]{3,4}[0-9]{6}[A-Z0-9]{3}$/);
const selector = { embarque: id.optional(), expediente: z.string().trim().regex(/^[a-z\d-]{1,40}$/i).optional() };
const unico = (p: { embarque?: string; expediente?: string }) => !!p.embarque !== !!p.expediente;
const titulo = z.string().regex(/^[\p{Letter}\d _/#.()-]{1,64}$/u).catch("Sin clasificar");
const lado = z.enum(["venta", "compra"]);
const traza = z.object({ id, fecha, importe, moneda });
const banco = traza.extend({ cuenta: id, statementId: id, version: cantidad });
const clase = z.enum(["cobro", "pago", "ajuste", "aplicacion_anticipo"]);
const financiera = z.discriminatedUnion("tipo", [
  traza.extend({ tipo: z.literal("documento"), lado, folio, estado: titulo, saldo: importe.nullable() }),
  traza.extend({ tipo: z.literal("liquidacion"), lado, documento: id, clase, lote: id.nullable(), cuenta: id.nullable() }),
  traza.extend({ tipo: z.literal("partida_lote"), lado, documento: id, lote: id, folio, clase: clase.optional() }),
  traza.extend({ tipo: z.literal("movimiento"), pagos: z.array(id), lote: id.nullable(), cuenta: id, fuente: z.literal("apunte_erp"), estado: titulo }),
  banco.extend({ tipo: z.literal("aplicacion"), movimiento: id, linea: id, importeExtracto: importe }),
  banco.extend({ tipo: z.literal("candidato"), fuente: z.literal("referencia_extracto"), referencia }),
]);

export const conciliarEmbarque: Lector = {
  name: "lc_conciliar_embarque",
  description:
    "Cotejo de lectura desde el expediente. Distingue facturas, cobros, pagos, ajustes, anticipos, partidas de lote y aplicaciones vigentes a extractos verificados. Busca candidatos en el extracto por BL, contenedor o referencia de débito de 6–64 caracteres. Los candidatos necesitan soporte adicional. inicio y fin acotan sólo la búsqueda de candidatos, hasta 366 días. Consulta las páginas completas.",
  schema: z.strictObject({ ...selector, inicio: fecha.optional(), fin: fecha.optional(),
    referencia: referencia.optional(), cursor: cursor.optional() })
    .refine(p => unico(p) && !!p.inicio === !!p.fin && (!p.inicio || p.inicio <= p.fin!)),
  salida(r, base) {
    const datos = z.object({ ...paginacion, filas: z.array(financiera),
      resumen: z.object({ id, expediente: folio, inicioBusqueda: fecha, finBusqueda: fecha }) }).parse(r);
    return { ...datos, urlEmbarque: new URL("/embarques/" + datos.resumen.id, base).href,
      filas: datos.filas.map(f => {
        if (f.tipo === "aplicacion" || f.tipo === "candidato") {
          return { ...f, url: linkBanco(base, f.cuenta, f.fecha, f.tipo === "aplicacion" ? f.linea : f.id).href };
        }
        if (f.tipo === "liquidacion" && f.lado === "venta") {
          return { ...f, url: linkCobro(base, f.documento, f.id).href };
        }
        if (f.tipo === "documento") {
          return { ...f, url: new URL((f.lado === "venta" ? "/facturacion/" : "/compras/facturas/") + f.id, base).href };
        }
        return f;
      }) };
  },
};

const origen = z.object({
  embarque: id, expediente: folio, factura: id, folio, uuid: fiscalUuid.nullable(), metodo: titulo.nullable(),
  fecha, moneda, importe, estado: titulo, ejercicioRep: z.int().min(2000).max(2200),
  pagos: z.array(traza.extend({ estadoRep: titulo, uuidRep: fiscalUuid.nullable().catch(null) })),
});
const comprobante = z.object({
  uuid: fiscalUuid, folio, estadoSatGuardado: titulo, sustituido: z.boolean(),
  verificadoEl: z.string().datetime({ offset: true }).nullable().catch(null),
});
const aplicacion = comprobante.extend({ fechaPago: fecha, importe, moneda, saldo: importe.nullable() });
const fiscal = z.object({
  consulta: z.enum(["sin_delegacion", "parcial", "completa"]),
  coincidencia: z.enum(["sin_cotejo", "uuid", "candidato", "ambiguo", "no_localizada"]),
  documento: comprobante.extend({ metodo: z.enum(["PPD","PUE"]).nullable(), fecha, moneda, importe }).optional(),
  rep: z.enum(["sin_cotejo", "aplicaciones_localizadas", "sin_aplicaciones_en_ejercicio", "parcial"]),
  aplicaciones: z.array(aplicacion),
  diferencias: z.array(z.enum(["metodo", "uuid_faltante", "pago_no_aplica_en_ppd", "fecha", "importe", "moneda", "rfc_cliente"])),
});
const sinCotejo = { consulta: "sin_delegacion", coincidencia: "sin_cotejo",
  rep: "sin_cotejo", aplicaciones: [], diferencias: [] } as const;

export const auditarFiscalEmbarque: Lector = {
  name: "lc_auditar_fiscal_embarque",
  description:
    "Compara el registro de una factura del embarque con Bóveda LibrePaq cuando la conexión tiene delegación de lectura. Busca aplicaciones REP por UUID en un ejercicio de emisión. Una coincidencia por folio, RFC, fecha y monto queda como candidata. Separa aplicaciones documentales, cobro ERP y vigencia local SAT. No timbra ni aplica.",
  schema: z.strictObject({ ...selector, factura: id, ejercicioRep: z.int().min(2000).max(2200).optional() }).refine(unico),
  salida(r, base) {
    const x = origen.parse(r);
    return { ...x, urlFactura: new URL("/facturacion/" + x.factura, base).href,
      boveda: fiscal.parse(r.boveda ?? sinCotejo) };
  },
};

const ambito = z.object({
  acceso: id, org: z.guid(), company: z.string().min(1), cutoff: fecha, revision: cantidad,
  clienteRfc: rfc.nullable().catch(null), emisorRfc: rfc,
  habilitado: z.literal(true),
});
const abono = z.object({
  invoice: fiscalUuid, paid_on: fecha, paid: importe, unit: moneda, balance: importe.nullable(),
});
const fila = z.object({
  uuid: fiscalUuid, folio: z.string().nullable(), type: z.enum(["I", "P"]), issued: fecha, issuer: rfc,
  recipient: rfc, method: z.string().nullable(), currency: moneda, total: importe,
  satStatus: titulo, satCheckedAt: z.string().nullable(), superseded: z.boolean(),
  paymentCount: cantidad, payments: z.array(abono),
});
const respuesta = z.object({
  scope: z.object({ company: z.string(), kind: z.literal("traditional"), year: z.int(), fromPeriod: z.int(), toPeriod: z.int() }),
  dataVersion: z.string().regex(/^[a-f\d]{64}$/),
  coverage: z.object({ source: z.literal("vault"), status: z.string() }),
  rows: z.array(fila).max(100), nextCursor: z.string().nullable(),
});
const detallesPago = z.object({
  scope: respuesta.shape.scope, dataVersion: respuesta.shape.dataVersion, nextCursor: respuesta.shape.nextCursor,
  rows: z.array(abono).max(100),
});
type Leer = ReturnType<typeof clienteCotejo>;
type Periodo = { year: number; desde: number; hasta: number };

function verificar(r: z.infer<typeof respuesta>["scope"], company: string, year: number, desde: number, hasta: number) {
  if (r.company !== company || r.year !== year || r.fromPeriod !== desde || r.toPeriod !== hasta) throw Error("MCP_ACCESO");
}
function comprobanteLeido(v: z.infer<typeof fila>) {
  return { uuid: v.uuid, folio: folio.parse(v.folio), estadoSatGuardado: v.satStatus, sustituido: v.superseded,
    verificadoEl: v.satCheckedAt };
}
function decimales(valor: string) {
  return valor.includes(".") ? valor.replace(/0+$/, "").replace(/\.$/, "") : valor;
}

async function traerComprobantes(leer: Leer, company: string, args: Datos, periodo: Periodo, max: number) {
  const { year, desde, hasta } = periodo;
  const filas: z.infer<typeof fila>[] = [];
  const consulta = { ...args, book: "traditional", year, fromPeriod: desde, toPeriod: hasta, direction: "EMITIDO",
    dateBasis: "issued", limit: 100 };
  let cursor: string | undefined;
  let version: string | undefined;
  let coberturaCompleta = true;
  do {
    const r = respuesta.parse(await leer("lp_consultar_cfdi", { ...consulta, cursor, dataVersion: version }));
    verificar(r.scope, company, year, desde, hasta);
    if (version && r.dataVersion !== version || r.nextCursor && r.nextCursor === cursor) throw Error("MCP_VERSION");
    version = r.dataVersion;
    coberturaCompleta = coberturaCompleta && r.coverage.status === "complete";
    filas.push(...r.rows);
    cursor = r.nextCursor ?? undefined;
  } while (cursor && --max > 0);
  return { filas, completa: !cursor && coberturaCompleta };
}

async function todasAplicaciones(leer: Leer, v: z.infer<typeof fila>, company: string, year: number) {
  if (v.paymentCount <= v.payments.length) return v.payments;
  const ps: z.infer<typeof abono>[] = [];
  let cursor: string | undefined;
  let version: string | undefined;
  for (let i = 0; i < 5; i++) {
    const r = detallesPago.parse(await leer("lp_consultar_cfdi", { book: "traditional", year, fromPeriod: 1, toPeriod: 12,
      detail: "payments", uuid: v.uuid, dateBasis: "issued", cursor, dataVersion: version, limit: 100 }));
    verificar(r.scope, company, year, 1, 12);
    if (version && r.dataVersion !== version || r.nextCursor && r.nextCursor === cursor) throw Error("MCP_VERSION");
    version = r.dataVersion;
    ps.push(...r.rows);
    if (!r.nextCursor) {
      if (ps.length !== v.paymentCount) throw Error("MCP_VERSION");
      return ps;
    }
    cursor = r.nextCursor;
  }
  throw Error("MCP_RANGO");
}

function compararFactura(f: z.infer<typeof origen>, d: z.infer<typeof fila>, clienteRfc: string | null) {
  const metodo = d.method === "PPD" || d.method === "PUE" ? d.method : null;
  const diferencias = [
    ...(!f.uuid ? ["uuid_faltante"] : []),
    ...(metodo && f.metodo !== metodo ? ["metodo"] : []),
    ...(f.fecha !== d.issued ? ["fecha"] : []),
    ...(f.moneda !== d.currency ? ["moneda"] : []),
    ...(decimales(f.importe) !== decimales(d.total) ? ["importe"] : []),
    ...(clienteRfc && clienteRfc !== d.recipient ? ["rfc_cliente"] : []),
    ...(metodo === "PPD" && f.pagos.some(p => /^no *aplica$/i.test(p.estadoRep)) ? ["pago_no_aplica_en_ppd"] : []),
  ];
  return { diferencias, documento: { ...comprobanteLeido(d), metodo, fecha: d.issued, moneda: d.currency, importe: d.total },
    coincidencia: f.uuid ? "uuid" : "candidato" };
}

async function buscarAplicaciones(leer: Leer, company: string, d: z.infer<typeof fila>, year: number) {
  const reps = await traerComprobantes(leer, company, { type: "P", counterparty: d.recipient },
    { year, desde: 1, hasta: 12 }, 6);
  const aplicaciones = [];
  for (const v of reps.filas) {
    if (v.type !== "P" || v.issuer !== d.issuer || v.recipient !== d.recipient) continue;
    for (const p of await todasAplicaciones(leer, v, company, year)) {
      if (p.invoice === d.uuid) aplicaciones.push({ ...comprobanteLeido(v),
        fechaPago: p.paid_on, importe: p.paid, moneda: p.unit, saldo: p.balance });
    }
  }
  return { consulta: reps.completa ? "completa" : "parcial", aplicaciones,
    rep: !reps.completa ? "parcial" : aplicaciones.length ? "aplicaciones_localizadas" : "sin_aplicaciones_en_ejercicio" };
}

export async function cotejarFiscal(
  datos: Datos,
  conectar: (a: z.infer<typeof ambito>) => Leer = clienteCotejo,
): Promise<z.infer<typeof fiscal>> {
  const scope = ambito.safeParse(datos.interno);
  if (!scope.success) return fiscal.parse(sinCotejo);
  const a = scope.data;
  let leer: Leer;
  try { leer = conectar(a); } catch { return fiscal.parse(sinCotejo); }
  try {
    const f = origen.parse(datos);
    if (!f.uuid && (!f.folio || !a.clienteRfc)) return fiscal.parse({ ...sinCotejo, consulta: "parcial" });
    const [year, mes] = f.fecha.split("-").map(Number);
    const { filtro, periodo } = f.uuid
      ? { filtro: { uuid: f.uuid }, periodo: { year, desde: 1, hasta: 12 } }
      : { filtro: { folio: f.folio, currency: f.moneda }, periodo: { year, desde: mes, hasta: mes } };
    const busca = await traerComprobantes(leer, a.company, { type: "I", ...filtro }, periodo, 2);
    const candidatas = busca.filas.filter(v => v.type === "I" && v.issuer === a.emisorRfc && (f.uuid
      ? v.uuid === f.uuid
      : v.recipient === a.clienteRfc && v.issued === f.fecha && v.folio === f.folio && v.currency === f.moneda &&
        decimales(v.total) === decimales(f.importe)));
    if (!busca.completa || candidatas.length !== 1) return fiscal.parse({ ...sinCotejo,
      consulta: busca.completa ? "completa" : "parcial", coincidencia: candidatas.length > 1 ? "ambiguo" :
        busca.completa ? "no_localizada" : "sin_cotejo" });
    const d = candidatas[0];
    const info = compararFactura(f, d, a.clienteRfc);
    try {
      return fiscal.parse({ ...info, ...await buscarAplicaciones(leer, a.company, d, f.ejercicioRep) });
    } catch {
      return fiscal.parse({ ...info, consulta: "parcial", rep: "parcial", aplicaciones: [] });
    }
  } catch {
    return fiscal.parse({ ...sinCotejo, consulta: "parcial" });
  }
}

export function conAuditoriaFinanciera(invoke: Invoke): Invoke {
  return async (digest, action, args) => {
    const r = await invoke(digest, action, args);
    if (action !== "lectura" || args.nombre !== auditarFiscalEmbarque.name || !r.data || r.error || r.data.error) return r;
    const { interno, ...limpios } = r.data;
    const boveda = await cotejarFiscal({ ...limpios, interno });
    if (boveda.consulta !== "sin_delegacion") {
      const vigente = await invoke(digest, action, args);
      if (falloCuota(vigente)) return vigente;
      if (vigente.error || JSON.stringify(vigente.data) !== JSON.stringify(r.data)) {
        return { data: null, error: "MCP_VERSION" };
      }
    }
    return { ...r, data: { ...limpios, boveda } };
  };
}
