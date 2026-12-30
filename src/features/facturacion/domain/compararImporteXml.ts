import { formatCurrency } from "@/lib/formatters";
import type { FacturaDetalle } from "../types/detalle";

export type FacturaMigrada = Pick<FacturaDetalle, "numero" | "fecha_emision" | "moneda" | "total">;

function mismoFolio(c: Element, f: FacturaMigrada) {
  return c.localName === "Comprobante" && c.namespaceURI === "http://www.sat.gob.mx/cfd/4"
    && c.getAttribute("TipoDeComprobante") === "I" && c.getAttribute("Folio") === f.numero
    && !c.getAttribute("Serie") && c.getAttribute("Fecha")?.slice(0, 10) === f.fecha_emision
    && c.getAttribute("Moneda") === f.moneda;
}

// Sólo orienta tras el rechazo del servidor. Ningún valor de esta vista local
// se utiliza para autorizar, guardar un vínculo o registrar un cobro.
export function compararImporteXml(xml: string, f: FacturaMigrada): string | null {
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const c = doc.documentElement;
  if (!mismoFolio(c, f)) return null;

  const importe = (v: string | null | undefined) => v && /^\d{1,12}(\.\d{1,2}0*)?$/.test(v)
    ? Math.round(Number(v) * 100) : null;
  const total = importe(c.getAttribute("Total"));
  const migrado = Math.round(f.total * 100);
  if (!total || !Number.isSafeInteger(migrado) || total === migrado) return null;
  const impuestos = Array.from(c.children).find(h => h.localName === "Impuestos");
  const iva = importe(impuestos?.getAttribute("TotalImpuestosTrasladados"));
  const traslados = impuestos?.getElementsByTagNameNS(c.namespaceURI, "Traslado");
  const coincideIva = iva && total - migrado === iva && importe(c.getAttribute("SubTotal")) === migrado
    && traslados?.length && Array.from(traslados).every(t => t.getAttribute("Impuesto") === "002");
  const dinero = (valor: number) => formatCurrency(valor / 100, f.moneda);
  const detalle = coincideIva ? "La diferencia coincide con el IVA del XML." : "Revisa los conceptos del XML.";
  return `LibreCarga ${dinero(migrado)} · XML ${dinero(total)} · Diferencia ${dinero(Math.abs(total - migrado))}. ${detalle} Revisa el cobro del ERP anterior en Conciliación.`;
}
