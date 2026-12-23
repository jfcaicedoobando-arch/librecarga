/**
 * Precarga cliente, ruta y modo cuando se entra a `/cotizaciones/nueva?oportunidad=<id>`
 * desde una oportunidad que YA tiene `cliente_id` (por ejemplo cuando faltaba `Modo`
 * en la oportunidad y se guía al usuario a elegirlo en el Paso 1).
 */
import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";
import { fetchOportunidadParaCotizacion } from "@/features/cotizacion/services/oportunidadPrefill";
import { mapModoCrmACotizacion } from "@/features/crm/domain/modoCotizacion";
import type { CotizacionFormValues } from "@/features/cotizacion/types/form";
import { notifyInfo } from "@/lib/ui/appFeedback";

interface Deps {
  form: UseFormReturn<CotizacionFormValues>;
  oportunidadId: string | null;
  desdePricing: boolean;
  organizationId: string | null;
  enabled: boolean;
}

export function usePrefillOportunidadCliente({ form, oportunidadId, enabled, desdePricing, organizationId }: Deps) {
  const aplicado = useRef(false);
  const orgPricing = desdePricing ? organizationId : undefined;

  useEffect(() => {
    if (!enabled || !oportunidadId || aplicado.current || orgPricing === null) return;
    const v = form.getValues();
    if (v.clienteId || v.oportunidadId || v.esProspecto) {
      aplicado.current = true;
      return;
    }
    let cancelado = false;
    void (async () => {
      const data = await fetchOportunidadParaCotizacion(oportunidadId, orgPricing);
      if (cancelado || !data?.cliente_id) return;
      const cur = form.getValues();
      if (cur.clienteId || cur.oportunidadId || cur.esProspecto) {
        aplicado.current = true;
        return;
      }
      aplicado.current = true;
      const opts = { shouldDirty: true, shouldValidate: true } as const;
      form.setValue("esProspecto", false, opts);
      form.setValue("clienteId", data.cliente_id, opts);
      form.setValue("oportunidadId", data.id, opts);
      if (data.moneda === "USD" || data.moneda === "MXN") {
        form.setValue("monedaCrm", data.moneda, { shouldDirty: true });
      }
      if (data.origen) form.setValue("origen", data.origen, { shouldDirty: true });
      if (data.destino) form.setValue("destino", data.destino, { shouldDirty: true });
      if (data.puerto_origen_id) form.setValue("puertoOrigenId", data.puerto_origen_id, { shouldDirty: true });
      if (data.puerto_destino_id) form.setValue("puertoDestinoId", data.puerto_destino_id, { shouldDirty: true });
      const modo = mapModoCrmACotizacion(data.modo);
      if (modo) {
        form.setValue("modo", modo, opts);
      } else {
        form.setValue("modo", "", { shouldDirty: false });
        notifyInfo(undefined, {
          title: "Elige el modo de transporte",
          description: "Selecciona Marítimo, Aéreo, Terrestre o Multimodal en el Paso 1 para continuar.",
        });
      }
    })();
    return () => { cancelado = true; };
  }, [enabled, oportunidadId, orgPricing, form]);
}
