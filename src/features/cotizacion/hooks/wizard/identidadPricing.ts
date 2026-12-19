import type { UseFormReturn } from "react-hook-form";
import type { CotizacionFormValues } from "@/features/cotizacion/types";

export function tarifaIdPricing(v: Pick<CotizacionFormValues, "tarifaId" | "almacenajeTarifaId">): string | null {
  return v.tarifaId || v.almacenajeTarifaId || null;
}

export function identidadPricingCoincide(v: CotizacionFormValues): boolean {
  const p = v.pricingOrigen;
  const tarifaId = tarifaIdPricing(v);
  return Boolean(
    p && v.pricingSolicitudId === p.solicitudId
    && (v.esProspecto ? !p.clienteId && !v.clienteId : !!p.clienteId && v.clienteId === p.clienteId)
    && v.oportunidadId === p.oportunidadId
    && Boolean(tarifaId) && tarifaId === p.tarifaId,
  );
}

export function puedeRecordarIdentidadPricing(
  v: CotizacionFormValues,
  solicitudId: string | null,
): boolean {
  return Boolean(
    solicitudId
    && (v.esProspecto ? !v.clienteId : v.clienteId)
    && v.oportunidadId
    && tarifaIdPricing(v),
  );
}

export function recordarIdentidadPricing(form: UseFormReturn<CotizacionFormValues>, solicitudId: string | null, organizationId: string) {
  const v = form.getValues();
  const tarifaId = tarifaIdPricing(v);
  const aplica = Boolean(solicitudId && (v.esProspecto ? !v.clienteId : v.clienteId) && v.oportunidadId && tarifaId);
  form.setValue("pricingOrigen", aplica ? { solicitudId: solicitudId!, organizationId, clienteId: v.clienteId, oportunidadId: v.oportunidadId, tarifaId: tarifaId! } : null);
  form.setValue("pricingSolicitudId", aplica ? solicitudId : null, { shouldDirty: true });
}

/** Un vínculo pendiente no se descarta: primero se reconcilia el mismo ID. */
export function limpiarIdentidadPricingObsoleta(form: UseFormReturn<CotizacionFormValues>) {
  const v = form.getValues();
  if (v.pricingVinculoPendienteId || !v.pricingSolicitudId || identidadPricingCoincide(v)) return;
  form.setValue("pricingSolicitudId", null, { shouldDirty: true });
  form.setValue("pricingOrigen", null, { shouldDirty: true });
}
