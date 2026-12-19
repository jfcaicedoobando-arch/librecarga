/**
 * Helpers para construir el payload Facturapi a partir de una factura interna.
 * Mantenemos pura la lógica para poder testearla sin red.
 *
 * Facturapi docs: https://docs.facturapi.io/api/
 */
import {
  formatDescripcionConReferencias,
  buildPdfCustomSection,
  type ReferenciasEmbarque,
} from "../_shared/referenciasEmbarque.ts";
export type { ReferenciasEmbarque } from "../_shared/referenciasEmbarque.ts";
import {
  esLineaNoObjeto,
  MSG_NO_OBJETO_RETENCIONES,
  retencionesIncompatiblesNoObjeto,
} from "../_shared/noObjetoFiscal.ts";
import { validarUsoCfdiIngreso } from "../_shared/usoCfdiFiscal.ts";
import { validarFormaMetodoPago } from "../_shared/formaMetodoPago.ts";


export interface ConceptoInterno {
  /** Origen del renglón; nunca se transmite como campo al PAC. */
  embarque_id?: string | null;
  /** undefined conserva el legado de cabecera; null indica una línea sin referencia. */
  referencias?: ReferenciasEmbarque | null;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  clave_sat?: string | null;
  clave_unidad?: string | null;
  unidad?: string | null;
  tasa_iva?: number | null; // 0.16, 0, etc.
  tipo_iva?: "gravado_16" | "gravado_8" | "tasa_0" | "exento" | "no_objeto" | null;
  /** Ola 3 — retención ISR normalizada (0.10 = 10%). */
  tasa_ret_isr?: number | null;
  /** Ola 3 — retención IVA normalizada (0.04, 0.106667). */
  tasa_ret_iva?: number | null;
}

export interface FacturaContext {
  serie?: string | null;
  forma_pago: string;        // SAT 01, 03, 99 ...
  metodo_pago: string;       // PUE / PPD
  uso_cfdi: string;          // Uso vigente para CFDI de ingreso.
  moneda: string;            // MXN / USD
  tipo_cambio: number;
  receptor: {
    legal_name: string;
    tax_id: string;
    tax_system: string;      // régimen SAT 601, 612, etc.
    address: { zip: string };
    email?: string | null;
  };
  conceptos: ConceptoInterno[];
  /** UUID de la factura sustituida cuando este CFDI la reemplaza (relación SAT 04). */
  sustituye_uuid?: string | null;
  /** v13.208.0 — Expediente y BLs del embarque para propagar al CFDI y al PDF. */
  referencias?: ReferenciasEmbarque | null;
  /**
   * v13.303.2 (FIX-04.1) — Tag de correlación que se envía como `external_id` a
   * FacturAPI. Coincide con el `PENDING:<uuid>` que el edge function usa para
   * reclamar la fila; permite recuperar el CFDI cuando perdemos la respuesta.
   */
  external_id?: string | null;
}



export interface FacturapiPayload {
  type: "I";
  series?: string;
  use: string;
  payment_form: string;
  payment_method: string;
  currency: string;
  exchange?: number;
  external_id?: string;
  /** P0-B: llave oficial de idempotencia de FacturAPI (= claimTag). */
  idempotency_key?: string;
  related_documents?: Array<{ relationship: string; documents: string[] }>;
  /** v13.208.0 — Bloque HTML libre que FacturAPI imprime al pie del PDF. */
  pdf_custom_section?: string;
  customer: {
    legal_name: string;
    tax_id: string;
    tax_system: string;
    address: { zip: string };
    email?: string;
  };

  items: Array<{
    quantity: number;
    product: {
      description: string;
      product_key: string;
      price: number;
      unit_key: string;
      unit_name: string;
      tax_included: false;
      /** ObjetoImp SAT: "01" = no objeto de impuesto, "02" = sí objeto (default). */
      taxability?: "01" | "02";
      taxes: Array<{
        type: "IVA" | "ISR";
        rate: number;
        factor: "Tasa" | "Exento";
        withholding?: boolean;
      }>;
    };
  }>;
}


const RFC_RX = /^([A-ZÑ&]{3,4})\d{6}(?:[A-Z\d]{2}[A\d0-9])$/i;

export function isValidRfc(rfc: string | null | undefined): boolean {
  if (!rfc) return false;
  const v = rfc.trim().toUpperCase();
  if (v === "XAXX010101000" || v === "XEXX010101000") return true;
  return RFC_RX.test(v);
}

export function isValidZip(zip: string | null | undefined): boolean {
  return !!zip && /^\d{5}$/.test(zip.trim());
}

export interface ValidationIssue { field: string; message: string }

export function validateContext(ctx: FacturaContext): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isValidRfc(ctx.receptor.tax_id)) issues.push({ field: "rfc", message: "RFC inválido" });
  if (!isValidZip(ctx.receptor.address.zip)) issues.push({ field: "codigo_postal", message: "Código postal del receptor requerido (5 dígitos)" });
  if (!ctx.receptor.tax_system) issues.push({ field: "regimen_fiscal", message: "Régimen fiscal del receptor requerido" });
  issues.push(...validarUsoCfdiIngreso({ rfc: ctx.receptor.tax_id, regimen: ctx.receptor.tax_system, usoCfdi: ctx.uso_cfdi }));
  // P1 · Auditoría fiscal — el servidor es la autoridad de la pareja
  // MétodoPago/FormaPago: PPD (no pagada) exige 99; PUE (ya pagada) exige una
  // clave real del catálogo. Así no se emite con un dato obsoleto al cambiar
  // PUE↔PPD. La forma real del cobro posterior vive en el REP, no aquí.
  for (const issue of validarFormaMetodoPago(ctx.forma_pago, ctx.metodo_pago)) {
    issues.push({ field: issue.field, message: issue.message });
  }
  if (!ctx.conceptos.length) issues.push({ field: "conceptos", message: "La factura no tiene conceptos" });
  ctx.conceptos.forEach((c, i) => {
    if (!c.clave_sat) issues.push({ field: `conceptos[${i}].clave_sat`, message: `Concepto "${c.descripcion}" sin clave SAT` });
    if (!c.clave_unidad) issues.push({ field: `conceptos[${i}].clave_unidad`, message: `Concepto "${c.descripcion}" sin clave de unidad SAT` });
    if (c.cantidad <= 0) issues.push({ field: `conceptos[${i}].cantidad`, message: `Cantidad inválida` });
    if (c.precio_unitario < 0) issues.push({ field: `conceptos[${i}].precio_unitario`, message: `Precio inválido` });
    // P1 · IVA — ObjetoImp 01 no admite nodo de impuestos: fail-closed antes
    // del claim y del PAC (no se depende de que Facturapi lo rechace).
    if (retencionesIncompatiblesNoObjeto(c)) {
      issues.push({
        field: `conceptos[${i}].retenciones`,
        message: `Concepto "${c.descripcion}": ${MSG_NO_OBJETO_RETENCIONES}`,
      });
    }
  });
  // Facturapi confirmó por ticket que `payment_method` es del CFDI completo y
  // `taxability` es por concepto: una factura PPD con renglones no objeto SÍ se
  // emite. La única limitación vive en el complemento de pago (ver
  // `facturapi-emitir-rep/trasladoDr.ts`) y se advierte en la UI, no se bloquea.

  return issues;
}

type TipoIvaLinea = NonNullable<ConceptoInterno["tipo_iva"]>;
type LineaTax = FacturapiPayload["items"][number]["product"]["taxes"][number];

/** Tratamiento efectivo del renglón (sin inferir más allá del legado tasa 0). */
function resolverTipoIvaLinea(c: ConceptoInterno): TipoIvaLinea {
  return c.tipo_iva ?? (c.tasa_iva === 0 ? "tasa_0" : "gravado_16");
}

/** Tasa canónica del traslado según el tratamiento declarado. */
function tasaTrasladoLinea(c: ConceptoInterno, tipo: TipoIvaLinea): number {
  if (tipo === "tasa_0") return 0;
  return c.tasa_iva ?? (tipo === "gravado_8" ? 0.08 : 0.16);
}

/**
 * Nodo de impuestos del renglón: traslado + retenciones (withholding: true).
 * P1 · IVA — con ObjetoImp 01 el arreglo queda VACÍO: la combinación con
 * retenciones se bloquea en `validateContext` y aquí nunca se agrega nada.
 */
function buildTaxesLinea(c: ConceptoInterno, tipo: TipoIvaLinea, noObjeto: boolean): LineaTax[] {
  if (noObjeto) return [];
  const taxes: LineaTax[] = tipo === "exento"
    ? [{ type: "IVA", rate: 0, factor: "Exento" }]
    : [{ type: "IVA", rate: tasaTrasladoLinea(c, tipo), factor: "Tasa" }];
  const retIsr = Number(c.tasa_ret_isr ?? 0);
  const retIva = Number(c.tasa_ret_iva ?? 0);
  if (retIsr > 0) taxes.push({ type: "ISR", rate: retIsr, factor: "Tasa", withholding: true });
  if (retIva > 0) taxes.push({ type: "IVA", rate: retIva, factor: "Tasa", withholding: true });
  return taxes;
}

/** La ausencia explícita de vínculo no hereda el embarque de otra línea. */
function referenciasDelConcepto(c: ConceptoInterno, ctx: FacturaContext): ReferenciasEmbarque | null | undefined {
  return c.referencias === undefined ? ctx.referencias : c.referencias;
}

export function buildFacturapiPayload(ctx: FacturaContext): FacturapiPayload {

  const payload: FacturapiPayload = {
    type: "I",
    use: ctx.uso_cfdi,
    payment_form: ctx.forma_pago,
    payment_method: ctx.metodo_pago,
    currency: ctx.moneda,
    customer: {
      legal_name: ctx.receptor.legal_name,
      tax_id: ctx.receptor.tax_id.trim().toUpperCase(),
      tax_system: ctx.receptor.tax_system,
      address: { zip: ctx.receptor.address.zip.trim() },
    },
    items: ctx.conceptos.map((c) => {
      // ObjetoImp SAT: 01 = "No objeto de impuesto" (sin traslado de IVA, ni
      // tasa 0 ni factor Exento); 02 = sí objeto. Facturapi lo recibe como
      // `taxability` dentro de `product` (LineItem.product).
      const tipo = resolverTipoIvaLinea(c);
      const noObjeto = esLineaNoObjeto({ tipo_iva: tipo });
      return {
        quantity: c.cantidad,
        product: {
          // v13.208.0 — prefijo con Expediente + BLs (queda en el XML SAT).
          description: formatDescripcionConReferencias(c.descripcion, referenciasDelConcepto(c, ctx)),
          product_key: c.clave_sat ?? "",
          price: c.precio_unitario,
          unit_key: c.clave_unidad ?? "E48",
          unit_name: c.unidad ?? "Unidad de servicio",
          tax_included: false as const,
          // Sólo se envía cuando cambia el default de Facturapi ("02").
          ...(noObjeto ? { taxability: "01" as const } : {}),
          taxes: buildTaxesLinea(c, tipo, noObjeto),
        },
      };
    }),

  };
  if (ctx.serie) payload.series = ctx.serie;
  if (ctx.receptor.email) payload.customer.email = ctx.receptor.email;
  if (ctx.moneda !== "MXN" && ctx.tipo_cambio > 0) payload.exchange = ctx.tipo_cambio;
  // v13.303.2 (FIX-04.1) — tag de correlación para recuperar CFDIs "huérfanos".
  // P0-B: el MISMO tag viaja como `idempotency_key` (mecanismo oficial de
  // FacturAPI contra duplicados); `external_id` se conserva sólo para búsqueda.
  if (ctx.external_id) {
    payload.external_id = ctx.external_id;
    payload.idempotency_key = ctx.external_id;
  }

  if (ctx.sustituye_uuid) {
    // SAT relación 04 = "Sustitución de los CFDI previos".
    // FacturAPI v2 (endpoint /v2/invoices) espera el shape agrupado:
    //   related_documents: [{ relationship, documents: ["<uuid>", ...] }]
    // Enviar `{ relationship, uuid }` provoca: `"related_documents[0].uuid" is not allowed`.
    payload.related_documents = [{ relationship: "04", documents: [ctx.sustituye_uuid] }];
  }
  // v13.208.0 — bloque "Referencias del embarque" al pie del PDF de FacturAPI.
  const pdfSection = [...new Set(ctx.conceptos.map((c) =>
    buildPdfCustomSection(referenciasDelConcepto(c, ctx))
  ).filter(Boolean))].join("");
  if (pdfSection) payload.pdf_custom_section = pdfSection;
  return payload;
}
