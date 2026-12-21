/**
 * Helper para procesar una factura PDF procesada por IA (proveedores
 * internacionales sin XML CFDI). Espejo de `procesarCfdiParsed` pero sin
 * validación de cuadre fiscal — los PDFs de proveedores internacionales
 * no cumplen las reglas de IVA por concepto del CFDI 4.0 mexicano.
 *
 * La UI SIEMPRE muestra los campos prellenados en modo edición para que el
 * usuario los revise y corrija antes de guardar.
 */
import type { CfdiParsedResponse, CfdiConceptoParsed } from "@/features/cxp/services";
import { findProveedorByRfcEnOrg } from "@/features/proveedor/services";
import {
  buscarProveedorPorNombreEnOrg,
  type MatchOrigen,
} from "@/features/proveedor/services/matchProveedorPorNombre";
import type { FacturaFormValues } from "@/features/cxp/types";
import type { TcOrigen } from "@/features/cxp/types";
import { addDays, mapCfdiToValues, type PendingCfdi } from "./useNuevaFacturaProveedorForm.helpers";

export interface ProcesarPdfIaResult {
  values: FacturaFormValues;
  pendingCfdi: PendingCfdi;
  tcOrigen: TcOrigen;
  tcFechaAplicada?: string;
  askCrearProv: { rfc: string; nombre: string } | null;
  conceptos: CfdiConceptoParsed[];
  /** Cómo se identificó al proveedor; la UI avisa si fue por nombre. */
  matchOrigen: MatchOrigen;
}

/**
 * Resuelve el proveedor en cascada: Tax ID impreso → alias aprendido →
 * nombre normalizado. Muchas facturas asiáticas no imprimen Tax ID, así que
 * sin el respaldo por nombre el proveedor nunca se vincularía solo.
 */
async function resolverProveedor(
  rfc: string,
  nombre: string,
  organizationId: string | null,
): Promise<{ provId: string; provNombre: string; origen: MatchOrigen }> {
  // El nombre y los alias sólo son evidencia cuando no hay identificador.
  // Una consulta fallida debe interrumpir la captura, no ofrecer crear un duplicado.
  if (rfc.trim()) {
    const found = await findProveedorByRfcEnOrg(rfc.trim(), organizationId);
    if (found) return { provId: found.id, provNombre: found.nombre, origen: "tax_id" };
  } else {
    const { proveedor, origen } = await buscarProveedorPorNombreEnOrg(nombre, organizationId);
    if (proveedor) return { provId: proveedor.id, provNombre: proveedor.nombre, origen };
  }
  return { provId: "", provNombre: nombre, origen: "ninguno" };
}

function monedaExtraida(data: CfdiParsedResponse): string {
  const moneda = data.cfdi.moneda;
  if (data.moneda_confianza === "baja") return "";
  // El extractor anterior también devolvía USD cuando faltaba la moneda.
  if (moneda === "USD" && data.moneda_confianza !== "alta") return "";
  return ["MXN", "USD", "EUR"].includes(moneda) ? moneda : "";
}

export async function procesarPdfIaParsed(
  data: CfdiParsedResponse,
  files: { pdf: File },
  organizationId: string | null,
): Promise<ProcesarPdfIaResult> {
  const c = data.cfdi;

  const { provId, provNombre, origen } = await resolverProveedor(
    c.emisor.rfc ?? "",
    c.emisor.nombre ?? "",
    organizationId,
  );
  const askCrearProv = provId ? null : { rfc: c.emisor.rfc ?? "", nombre: c.emisor.nombre ?? "" };

  const values = mapCfdiToValues(data, provId, provNombre);
  // No sustituir el folio por un UUID ni la fecha del documento por el día de carga.
  values.folio = data.folio_confianza === "baja" ? "" : c.folio?.trim() || "";
  values.emision = addDays(c.fecha, 0);
  values.vencimiento = addDays(values.emision, values.diasCredito);
  const pendingCfdi: PendingCfdi = {
    uuid: "",                          // PDF-IA no tiene UUID fiscal SAT
    rfcEmisor: c.emisor.rfc || "",
    xmlFile: null,                     // sin XML — sólo PDF
    pdfFile: files.pdf,
    origen: "pdf_ia",
    nombreEmisorDetectado: c.emisor.nombre || "",
    lecturaPdf: {
      proveedorId: provId, folio: values.folio, fecha: values.emision,
      moneda: monedaExtraida(data),
      total: Number.isFinite(c.total) && c.total > 0 ? c.total : null,
    },
  };

  const usaTcIa = c.moneda !== "MXN" && Number(c.tipo_cambio) > 0;
  return {
    values,
    pendingCfdi,
    tcOrigen: usaTcIa ? "manual" : "vacio",  // el usuario debe revisarlo
    tcFechaAplicada: undefined,
    askCrearProv,
    conceptos: c.conceptos ?? [],
    matchOrigen: origen,
  };
}
