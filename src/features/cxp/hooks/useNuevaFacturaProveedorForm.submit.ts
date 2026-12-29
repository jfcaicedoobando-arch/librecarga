/**
 * Orquestación del submit de captura de factura de proveedor.
 * Extraído para respetar Power-of-10 (≤200 líneas por archivo).
 */

import { normalizarConceptoPersistible } from "../utils/conceptosPersistibles";
import { puedePersistirFactura } from "./useNuevaFacturaProveedorForm.guard";
import { buscarFacturaDuplicadaFolio } from "@/features/cxp/services";
import {
  buscarCfdiDuplicado, describirFacturaExistente, type FacturaExistentePorUuid,
} from "./useNuevaFacturaProveedorForm.dup";

import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import type { FacturaFormValues } from "@/features/cxp/types";
import type { EmbarqueSeleccionado } from "@/features/cxp/types";
import { buildPayload, type PendingCfdi, type VinculoLinea } from "./useNuevaFacturaProveedorForm.helpers";
import {
  buildFacturaSuccessDescription,
} from "./useNuevaFacturaProveedorForm.sideEffects";
import type { CfdiConceptoParsed } from "@/features/cxp/services";
import { completarCapturaProveedor, type CapturaPendiente } from "../application/completarCapturaProveedor";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { getErrorMessage } from "@/lib/errors";
import { prevalidarVinculosCosto } from "@/features/cxp/services/prevalidarVinculosCosto";
import type { VincularSafeResult } from "./useNuevaFacturaProveedorForm.sideEffects";
import type { VinculoFacturaAtomico } from "@/features/cxp/services/proveedorFacturas.crud";

function accionVerFactura(id: string, onVerFactura?: (id: string) => void, label = "Ver factura") {
  return onVerFactura ? { label, onClick: () => onVerFactura(id) } : undefined;
}

function notificarCfdiDuplicado(
  f: FacturaExistentePorUuid, method: string, sufijo: string, onVerFactura?: (id: string) => void,
) {
  notifyError(undefined, {
    title: "Este CFDI ya está capturado",
    description: `Ya existe como ${describirFacturaExistente(f)}. ${sufijo}`,
    method,
    action: accionVerFactura(f.id, onVerFactura),
  });
}

export async function handleSubmitError(e: unknown, uuidFiscal?: string | null, onVerFactura?: (id: string) => void) {
  const err = e as { message?: string; code?: string; details?: string; constraint?: string };
  const blob = `${err.message ?? ""} ${err.details ?? ""} ${err.constraint ?? ""}`.toLowerCase();
  if (err.code === "23505" && /uuid_fiscal/.test(blob)) {
    const r = await buscarCfdiDuplicado(uuidFiscal);
    if (r.estado === "existe") {
      notificarCfdiDuplicado(r.factura, "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_1",
        "Búscala en Compras › Facturas en vez de volver a capturarla.", onVerFactura);
    } else {
      notifyError(undefined, {
        title: "Este CFDI ya está capturado",
        description: "Ya existe una factura viva con este UUID fiscal, pero no tienes permiso para verla o la consulta falló. Pide a un administrador que la revise en Compras › Facturas.",
        method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_1",
      });
    }
  } else if (err.code === "23502" && /categoria_presupuesto_id/.test(blob)) {
    // P0-2 (R5): NOT NULL de la categoría contable — mensaje de negocio correcto.
    notifyError(undefined, {
      title: "Falta la categoría contable",
      description: "Selecciona la categoría de presupuesto antes de guardar la factura.",
      method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_CATEGORIA",
    });
  } else if (err.code === "23505" && /proveedor_facturas_org_prov_folio_uq/.test(blob)) {
    // P1-2: la llave única es proveedor + folio + fecha de emisión (vivas).
    notifyError(undefined, {
      title: "Folio duplicado para este proveedor",
      description: "Ya existe una factura viva con este folio y fecha de emisión para el proveedor. Cambia el folio o la fecha, o busca la factura existente en Compras › Facturas.",
      method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_FOLIO",
    });
  } else if (err.code === "23505") {
    notifyError(undefined, { title: "Registro duplicado", description: getErrorMessage(err), method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_DUP2" });
  } else {
    // P0-2 (R5): fallback genérico — nunca reutilizar un toast de negocio.
    notifyError(undefined, {
      title: "No se pudo capturar la factura",
      description: getErrorMessage(err),
      method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_2",
    });
  }
}

type FacturaCreada = { id?: string; estado_aprobacion?: string | null };

interface RunSubmitParams {
  values: FacturaFormValues;
  total: number;
  userId: string | undefined;
  organizationId: string | null;
  pendingCfdi: PendingCfdi | null;
  cfdiConceptos: ReadonlyArray<CfdiConceptoParsed>;
  vinculos: Record<string, VinculoLinea>;
  embarqueAdHoc: EmbarqueSeleccionado | null;
  /** v13.820.5 — Embarque del documento del buzón CxP (herencia si no hay vínculos). */
  embarqueOrigenId?: string | null;
  crearMutateAsync: (payload: ReturnType<typeof buildPayload> & { vinculosAtomicos?: VinculoFacturaAtomico[] }) => Promise<FacturaCreada | null | undefined>;
  setFolioError: () => void;
  onVerFactura?: (id: string) => void;
  confirmarAjustes?: import("@/features/cxp/utils/confirmarAjustesGrapa").ResolverAjustesGrapa;
}

export interface ResultadoSubmit {
  ok: boolean;
  /** Id de la factura creada; lo usa la captura desde el buzón CxP (v13.366.0). */
  facturaId: string | null;
  pendiente?: CapturaPendiente;
}

function notificarCaptura(created: FacturaCreada | null | undefined, sideResult: VincularSafeResult, onVerFactura?: (id: string) => void) {
  if (sideResult.vinculoFallido) return;
  const description = [
    buildFacturaSuccessDescription(sideResult),
    created?.estado_aprobacion === "pendiente" && "Pendiente de aprobación contable.",
  ].filter(Boolean).join(" · ");
  notifySuccess(undefined, {
    title: "Factura de proveedor capturada",
    description: description || undefined,
    action: created?.id ? accionVerFactura(created.id, onVerFactura, "Ver factura capturada") : undefined,
  });
}

/** Devuelve el id creado si la operación fue exitosa. */
export async function runSubmit(p: RunSubmitParams): Promise<ResultadoSubmit> {
  const scope = captureAuthOperationScope();
  const conceptos = p.cfdiConceptos.map(normalizarConceptoPersistible);
  if (!puedePersistirFactura(p.values, conceptos)) return { ok: false, facturaId: null };
  try {
    const dup = await buscarFacturaDuplicadaFolio(p.values.provId, p.values.folio, p.values.emision);
    if (dup) {
      p.setFolioError();
      notifyError(undefined, {
        title: "Factura duplicada",
        description: `Ya existe como ${describirFacturaExistente(dup)} con el folio ${p.values.folio.trim()} y fecha ${p.values.emision}. Si es un documento distinto, corrige el folio o la fecha de emisión.`,
        method: "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_DUP",
        action: accionVerFactura(dup.id, p.onVerFactura),
      });
      return { ok: false, facturaId: null };
    }
  } catch {
    // Si la verificación falla (red, RLS), continuamos: el UNIQUE de UUID fiscal sigue protegiendo.
  }

  const previo = await buscarCfdiDuplicado(p.pendingCfdi?.uuid);
  if (previo.estado === "existe") {
    notificarCfdiDuplicado(previo.factura, "FEATURES_CXP_HOOKS_USENUEVAFACTURAPROVEEDORFORM_UUID_PRE",
      "No se creó un duplicado.", p.onVerFactura);
    return { ok: false, facturaId: null };
  }

  if (Object.keys(p.vinculos).length > 0) {
    try {
      if (!p.organizationId) throw new Error("No se identificó la organización de la factura.");
      await prevalidarVinculosCosto(p.organizationId, {
        proveedorId: p.values.provId, moneda: p.values.moneda,
      }, p.vinculos);
    } catch (error: unknown) {
      notifyError(undefined, {
        title: "No se pueden vincular los costos",
        description: getErrorMessage(error),
        error, method: "CXP_PREVALIDAR_VINCULOS_COSTO",
      });
      return { ok: false, facturaId: null };
    }
  }

  try {
    const vinculosAtomicos = Object.entries(p.vinculos).map(([concepto_costo_id, v]) => ({
      concepto_costo_id, descripcion: v.descripcion, monto: v.monto,
    }));
    const created = await p.crearMutateAsync({
      ...buildPayload({ values: p.values, total: p.total, userId: p.userId, pendingCfdi: p.pendingCfdi, vinculos: p.vinculos, embarqueAdHoc: p.embarqueAdHoc, embarqueOrigenId: p.embarqueOrigenId }),
      vinculosAtomicos,
    });
    return await concluirCaptura(p, { created, conceptos, scope, yaVinculado: vinculosAtomicos.length > 0 });
  } catch (e) {
    await handleSubmitError(e, p.pendingCfdi?.uuid, p.onVerFactura);
    return { ok: false, facturaId: null };
  }
}

async function concluirCaptura(p: RunSubmitParams, datos: {
  created: FacturaCreada | null | undefined;
  conceptos: readonly CfdiConceptoParsed[];
  scope: ReturnType<typeof captureAuthOperationScope>;
  yaVinculado: boolean;
}): Promise<ResultadoSubmit> {
  const { created, conceptos, scope, yaVinculado } = datos;
  const resultado = { ok: true, facturaId: created?.id ?? null };
  if (!scope.isCurrent()) return { ...resultado, ok: false };
  if (!created?.id) {
    notificarCaptura(created, {}, p.onVerFactura);
    return resultado;
  }
  const pendiente = completarCapturaProveedor({
    ...p, facturaId: created.id, conceptos, scope, yaVinculado: yaVinculado,
    alCompletar: (vinculo) => notificarCaptura(created, vinculo, p.onVerFactura),
  });
  if (await pendiente.reintentar()) return resultado;
  return { ...resultado, pendiente };
}
