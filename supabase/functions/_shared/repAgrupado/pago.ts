import { validarXmlRep } from "../validarXmlRep.ts";
import { exigir, horaPago, type Resumen, type Vista } from "./contrato.ts";
import { abrir, centavos, clave, solo, todos, traslado, uno } from "./xml.ts";

// Hora civil del centro de México. Sólo se usa mediodía si no hay hora documentada.
export const horaSinSoporte = "12:00:00";
export function pagoAgrupado({ cliente, resumen }: Vista, hora = horaSinSoporte) {
  return {
    type: "P", series: "P",
    customer: { legal_name: cliente.nombre, tax_id: cliente.rfc, tax_system: cliente.regimen, address: { zip: cliente.cp } },
    complements: [{ type: "pago", data: [{
      payment_form: "03", currency: "MXN", date: resumen.fecha + "T" + hora + "-06:00",
      related_documents: resumen.facturas.map(f => ({
        uuid: f.uuid.toUpperCase(), folio_number: Number(f.folio), currency: "MXN",
        installment: 1, last_balance: f.aplicado, amount: f.aplicado, taxability: "02",
        taxes: [{ type: "IVA", rate: 0.16, base: f.base }],
      })),
    }] }],
  };
}

export type Timbre = { proveedor: string; rep: string; folio: string; xml: string };

export function comprobarPago(t: Timbre, s: Resumen) {
  validarXmlRep(t.xml, { uuid: t.rep, emisor: s.emisor, receptor: s.receptor, ambiente: "live", factura: s.facturas[0].uuid });
  const { raiz, r, complemento, receptor } = abrir(t.xml, "live");
  exigir(r.Serie === "P" && r.Serie + r.Folio === t.folio && receptor.UsoCFDI === "CP01");
  exigir(!todos(raiz, "CfdiRelacionados").length);
  const pagos = uno(complemento, "Pagos");
  solo(pagos, "Pago", "Totales");
  const p = uno(pagos, "Pago");
  solo(p, "DoctoRelacionado", "ImpuestosP");
  const hora = horaPago.safeParse(p.a.FechaPago?.slice(11));
  exigir(hora.success && p.a.FechaPago?.startsWith(s.fecha + "T") && p.a.FormaDePagoP === "03" && p.a.MonedaP === "MXN"
    && (!p.a.TipoCambioP || /^1(?:\.0+)?$/.test(p.a.TipoCambioP)) && centavos(p.a.Monto) / 100 === s.importe);
  const { base, iva } = comprobarAplicaciones(p, s);
  traslado(p, "P", base, iva);
  const totales = uno(pagos, "Totales").a;
  exigir(centavos(totales.MontoTotalPagos) === base + iva &&
    centavos(totales.TotalTrasladosBaseIVA16) === base && centavos(totales.TotalTrasladosImpuestoIVA16) === iva
    && Object.keys(totales).every(k => ["MontoTotalPagos", "TotalTrasladosBaseIVA16", "TotalTrasladosImpuestoIVA16"].includes(k)));
  return hora.data;
}

function comprobarAplicaciones(p: ReturnType<typeof uno>, s: Resumen) {
  const pendientes = new Map(s.facturas.map(f => [f.uuid, f]));
  let base = 0, iva = 0;
  for (const doc of todos(p, "DoctoRelacionado")) {
    const a = doc.a;
    const f = pendientes.get(clave(a.IdDocumento));
    exigir(f && !a.Serie && (!a.Folio || f.folio === a.Folio) && a.MonedaDR === "MXN" && a.ObjetoImpDR === "02"
      && (!a.EquivalenciaDR || /^1(?:\.0+)?$/.test(a.EquivalenciaDR)) && a.NumParcialidad === "1"
      && centavos(a.ImpSaldoAnt) / 100 === f.aplicado && centavos(a.ImpPagado) / 100 === f.aplicado
      && centavos(a.ImpSaldoInsoluto) === 0);
    solo(doc, "ImpuestosDR");
    const b = Math.round(f.base * 100), v = Math.round(f.iva * 100);
    traslado(doc, "DR", b, v);
    base += b; iva += v;
    pendientes.delete(f.uuid);
  }
  exigir(!pendientes.size && (base + iva) / 100 === s.importe);
  return { base, iva };
}
