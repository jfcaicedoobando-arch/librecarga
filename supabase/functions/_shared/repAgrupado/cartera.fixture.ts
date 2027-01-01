import type { Expediente, Resumen } from "./contrato.ts";
import type { Servicios } from "./flujo.ts";
import { pagoAgrupado } from "./pago.ts";

// Ejemplo de cartera externa con RFC, UUID, cliente y timbres ficticios.
const id = (i: number) => "bb000000-1111-4333-8444-" + String(i).padStart(12, "0");
export const movimiento = id(1), factura1 = id(2), factura2 = id(3), nota = id(4), rep = id(5);
const fecha = "2026-12-07";
const sello = (uuid: string) => '<t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="' + uuid +
  '" Version="1.1" SelloCFD="prueba" SelloSAT="ficticio" FechaTimbrado="2026-12-31T12:00:00" NoCertificadoSAT="00001000000000000001"/>';
const raiz = '<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Sello="prueba" NoCertificado="00001000000000000001" Version="4.0" ';
const partes = (uso: string) => '<c:Emisor Rfc="AAA010101AAA"/><c:Receptor Rfc="BBB010101BBB" Nombre="PRUEBA" ' +
  'DomicilioFiscalReceptor="06000" RegimenFiscalReceptor="601" UsoCFDI="' + uso + '"/>';

function origen(uuid: string, folio: number | null, fecha: string, base: number, iva: number) {
  return raiz + (folio ? 'TipoDeComprobante="I" MetodoPago="PPD" FormaPago="99" Folio="' + folio + '"' :
    'TipoDeComprobante="E" MetodoPago="PUE" FormaPago="15"') + ' Fecha="' + fecha + 'T10:30:00" Moneda="MXN" SubTotal="' +
    base + '" Total="' + (base + iva) + '">' +
    (folio ? "" : '<c:CfdiRelacionados TipoRelacion="01"><c:CfdiRelacionado UUID="' + factura2 + '"/></c:CfdiRelacionados>') +
    partes(folio ? "G03" : "G02") + '<c:Conceptos><c:Concepto ObjetoImp="02"/></c:Conceptos>' +
    '<c:Impuestos TotalImpuestosTrasladados="' + iva + '"><c:Traslados><c:Traslado Impuesto="002" TipoFactor="Tasa" ' +
    'TasaOCuota="0.160000" Base="' + base + '" Importe="' + iva + '"/></c:Traslados></c:Impuestos>' +
    '<c:Complemento>' + sello(uuid) + '</c:Complemento></c:Comprobante>';
}
export const xmls = [origen(factura1, 848, "2026-04-24", 24500, 3920), origen(factura2, 957, "2026-07-02", 41000, 6560),
  origen(nota, null, "2026-11-30", 11000, 1760)];

function impuestos(f: string, base: number, iva: number) {
  return '<p:Impuestos' + f + '><p:Traslados' + f + '><p:Traslado' + f + ' Impuesto' + f + '="002" TipoFactor' + f +
    '="Tasa" TasaOCuota' + f + '="0.160000" Base' + f + '="' + base + '" Importe' + f + '="' + iva +
    '"/></p:Traslados' + f + '></p:Impuestos' + f + '>';
}

export function timbre(s: Resumen) {
  const dr = s.facturas.map(f =>
    '<p:DoctoRelacionado IdDocumento="' + f.uuid + '" Folio="' + f.folio + '" MonedaDR="MXN" EquivalenciaDR="1" ' +
    'NumParcialidad="1" ObjetoImpDR="02" ImpSaldoAnt="' + f.aplicado + '" ImpPagado="' + f.aplicado + '" ImpSaldoInsoluto="0.00">' +
    impuestos("DR", f.base, f.iva) + '</p:DoctoRelacionado>').join("");
  return raiz + 'TipoDeComprobante="P" Serie="P" Folio="213" Moneda="XXX" Total="0" SubTotal="0">' +
    partes("CP01") + '<c:Complemento><p:Pagos xmlns:p="http://www.sat.gob.mx/Pagos20" Version="2.0">' +
    '<p:Totales MontoTotalPagos="63220" TotalTrasladosBaseIVA16="54500" TotalTrasladosImpuestoIVA16="8720"/>' +
    '<p:Pago FechaPago="2026-12-07T12:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="63220">' + dr + impuestos("P", 54500, 8720) +
    '</p:Pago></p:Pagos>' + sello(rep) + '</c:Complemento></c:Comprobante>';
}

export function escenario() {
  const abono: Expediente = { movimiento, cuenta: id(6), fecha, importe: 63220, emisor: "AAA010101AAA",
    estado: "disponible", version: "v1", nuevo: false };
  const creados: ReturnType<typeof pagoAgrupado>[] = [];
  const consultas: number[] = [];
  const simulacion = { perder: false, vigencia: true, cambio: (xml: string) => xml, aplicaciones: 0 };
  let externalId = "";
  const pac: Awaited<ReturnType<Servicios["proveedor"]>> = {
    identidad: "organizacion",
    comprobarPrevios: async () => {},
    async crear(carga, clave) {
      creados.push(carga);
      externalId = clave;
      if (simulacion.perder) throw new Error("Respuesta perdida");
      return "pac213";
    },
    localizar: async clave => clave === externalId ? "pac213" : null,
    descargar: async (proveedor, _clave, s) => ({ proveedor, rep, folio: "P213", xml: simulacion.cambio(timbre(s)) }),
  };
  const io: Servicios = {
    proveedor: async () => pac,
    async guardar(paso, d) {
      const nuevo = paso === "reservar" && abono.estado === "disponible";
      if (nuevo) Object.assign(abono, { estado: "reservado", resumen: d?.resumen, revision: d?.revision });
      if (paso === "registrar") Object.assign(abono, { estado: "emitido", proveedor: d?.proveedor });
      if (paso === "finalizar" && abono.estado !== "aplicado") {
        simulacion.aplicaciones++;
        Object.assign(abono, { estado: "aplicado", rep, folio: "P213", verificado: d?.verificado });
      }
      return { ...abono, nuevo };
    },
    cliente: async perfil => ({ ...perfil, id: id(7) }),
    archivos: async () => ({ xmls, cliente: id(7) }),
    async vigente(c) {
      consultas.push(c.total);
      if (!simulacion.vigencia) throw new Error("SAT no disponible");
      return "2026-12-31T19:00:00Z";
    },
  };
  return { io, abono, creados, consultas, simulacion, pac };
}
