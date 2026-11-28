/**
 * Efectos secundarios "best-effort" del submit de captura de factura de proveedor:
 *  - Subida de XML/PDF al storage de CFDI.
 *  - Vinculación de la factura con conceptos_costo existentes o creación ad-hoc.
 * Extraídos del controller para mantenerlo bajo el límite Power of 10.
 */
import { notifyBestEffortFallo } from "./useNuevaFacturaProveedorForm.bestEffort";

import {
  subirArchivosCfdiFactura,
  vincularFacturaAConceptos,
  crearConceptoCostoYVincular,
  crearAjustesFacturaProveedor,
  insertarConceptosCfdi,
  type CfdiConceptoParsed,
} from "@/features/cxp/services";
import type { FacturaFormValues } from "@/features/cxp/types";
import type { EmbarqueSeleccionado } from "@/features/cxp/types";
import type { PendingCfdi, VinculoLinea } from "./useNuevaFacturaProveedorForm.helpers";
import { registrarAliasProveedor } from "@/features/proveedor/services/matchProveedorPorNombre";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { confirmarAjustesGrapa } from "@/features/cxp/utils/confirmarAjustesGrapa";

/**
 * Persiste los conceptos del XML CFDI como líneas informativas de la factura.
 * Best-effort: si falla, la factura queda guardada y se muestra warning.
 */
export async function persistirConceptosCfdiSafe(params: {
  facturaId: string;
  organizationId: string | null;
  conceptos: ReadonlyArray<CfdiConceptoParsed>;
}): Promise<boolean> {
  if (!params.conceptos.length) return true;
  if (!params.organizationId) return false;
  try {
    await insertarConceptosCfdi({
      facturaId: params.facturaId,
      organizationId: params.organizationId,
      conceptos: params.conceptos,
      idempotente: true,
    });
    return true;
  } catch (e) {
    notifyBestEffortFallo("Factura guardada pero no se registraron los conceptos", e);
    return false;
  }
}

export async function uploadCfdiSafe(params: {
  facturaId: string;
  organizationId: string | null;
  pendingCfdi: PendingCfdi | null;
}): Promise<boolean> {
  if (!params.pendingCfdi) return true;
  try {
    await subirArchivosCfdiFactura({
      facturaId: params.facturaId,
      organizationId: params.organizationId,
      xmlFile: params.pendingCfdi.xmlFile,
      pdfFile: params.pendingCfdi.pdfFile,
    });
    return true;
  } catch (uploadErr) {
    notifyBestEffortFallo("Factura guardada pero el XML/PDF falló", uploadErr);
    return false;
  }
}

/**
 * Resultado de la vinculación best-effort para que el submit consolide un
 * único toast de éxito (evita doble toast reportado por Karol, 13.219.1).
 */
export interface VincularSafeResult {
  liquidados?: number;
  conceptoAdHocExpediente?: string;
  ajustesCreados?: number;
  /** La factura existe, pero no debe anunciarse éxito de vinculación. */
  vinculoFallido?: boolean;
}

export async function vincularSafe(params: {
  facturaId: string;
  organizationId: string | null;
  values: FacturaFormValues;
  total: number;
  vinculos: Record<string, VinculoLinea>;
  embarqueAdHoc: EmbarqueSeleccionado | null;
  /** Los vínculos ya fueron insertados junto con la factura en la RPC. */
  yaVinculado?: boolean;
  clientRequestId?: string;
}): Promise<VincularSafeResult> {
  const { facturaId, organizationId, values, total, vinculos, embarqueAdHoc } = params;
  if (!organizationId) return {};

  const lineas = Object.entries(vinculos).map(([conceptoCostoId, v]) => ({
    conceptoCostoId,
    descripcion: v.descripcion,
    monto: v.monto,
    montoOriginal: v.montoOriginal,
  }));

  if (lineas.length > 0) {
    try {
      if (!params.yaVinculado) {
        await vincularFacturaAConceptos({
          facturaId, organizationId,
          folio: values.folio.trim(),
          fechaEmision: values.emision,
          lineas,
        });
      }
      // Sólo excesos: una parcialidad no reduce el costo comprometido.
      let ajustesCreados = 0;
      let vinculoFallido = false;
      if (values.provId) {
        try {
          const r = await crearAjustesFacturaProveedor({
            facturaId, organizationId,
            folio: values.folio.trim(),
            fechaEmision: values.emision,
            moneda: values.moneda,
            proveedorId: values.provId,
            proveedorNombre: values.provNombre,
            vinculos,
            totalFactura: total,
            confirmarAjustes: confirmarAjustesGrapa,
          });
          ajustesCreados = r.ajustesCreados;
        } catch (ajErr) {
          notifyBestEffortFallo("Factura guardada, pero los ajustes de costo fallaron", ajErr);
          vinculoFallido = true;
        }
      }
      // Fase P.3: la liquidación la determina el trigger en BD a partir de pagos.
      return { liquidados: 0, ajustesCreados, vinculoFallido };
    } catch (linkErr) {
      notifyBestEffortFallo("Factura guardada, pero el vínculo con embarque falló", linkErr);
      return { vinculoFallido: true };
    }
  }

  if (embarqueAdHoc && values.provId) {
    try {
      await crearConceptoCostoYVincular({
        facturaId, organizationId,
        embarqueId: embarqueAdHoc.embarqueId,
        proveedorId: values.provId,
        proveedorNombre: values.provNombre,
        concepto: embarqueAdHoc.concepto || `Servicios ${values.provNombre}`,
        // Los costos del embarque son netos; IVA/IEPS y retenciones sólo afectan
        // el total por pagar de la factura, no la base del costo ad hoc.
        monto: Number(values.subtotal) || 0,
        moneda: values.moneda,
        folio: values.folio.trim(),
        fechaEmision: values.emision,
        // Idempotencia: si el submit se reintenta (doble clic, retry de red)
        // la RPC atómica devuelve el concepto ya creado en vez de duplicarlo.
        clientRequestId: params.clientRequestId ?? crypto.randomUUID(),
      });
      return { conceptoAdHocExpediente: embarqueAdHoc.expediente };
    } catch (e) {
      notifyBestEffortFallo("Factura guardada, pero no se pudo crear el concepto", e);
      return { vinculoFallido: true };
    }
  }
  return {};
}

export function buildFacturaSuccessDescription(r: VincularSafeResult): string | undefined {
  const parts: string[] = [];
  if (r.liquidados && r.liquidados > 0) {
    parts.push(r.liquidados === 1 ? "1 concepto marcado como pagado" : `${r.liquidados} conceptos marcados como pagados`);
  }
  if (r.conceptoAdHocExpediente) {
    parts.push(`Concepto creado en embarque ${r.conceptoAdHocExpediente}`);
  }
  if (r.ajustesCreados && r.ajustesCreados > 0) {
    parts.push(r.ajustesCreados === 1 ? "1 ajuste aplicado al embarque" : `${r.ajustesCreados} ajustes aplicados al embarque`);
  }
  return parts.length ? parts.join(" · ") : undefined;
}

/**
 * Registra el nombre que el proveedor usa en sus propios documentos como alias,
 * para que la siguiente factura PDF (sin Tax ID impreso) se empareje sola.
 * Nunca rompe el flujo de captura: es un efecto secundario best-effort.
 */
export async function aprenderAliasProveedorSafe(input: {
  values: FacturaFormValues;
  pendingCfdi: PendingCfdi | null;
  organizationId: string | null;
  userId: string | undefined;
}): Promise<void> {
  const nombreDoc = input.pendingCfdi?.nombreEmisorDetectado?.trim();
  if (input.pendingCfdi?.origen !== "pdf_ia" || !nombreDoc || !input.values.provId) return;
  try {
    await registrarAliasProveedor({
      proveedorId: input.values.provId,
      organizationId: input.organizationId,
      nombreDocumento: nombreDoc,
      userId: input.userId ?? null,
    });
  } catch (e) {
    reportCaughtError(e, { feature: "cxp", op: "aprender_alias_proveedor" });
  }
}
