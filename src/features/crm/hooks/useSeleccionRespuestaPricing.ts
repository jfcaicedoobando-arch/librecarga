import { useState } from "react";
import { useNavigate } from "react-router";
import { rutaCotizarRespuesta } from "@/features/crm/domain/pricing/rutaCotizarRespuesta";
import type { SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import type { TarifaRespuestaRow } from "@/features/crm/services/pricing/tarifasRespuesta";

export function useSeleccionRespuestaPricing(s: SolicitudPricingRow, tarifas: TarifaRespuestaRow[], puedeCotizar: boolean) {
  const navigate = useNavigate();
  const [transporteElegido, setTransporteElegido] = useState<string | null>(null);
  const [almacenElegido, setAlmacenElegido] = useState<string | null>(null);
  const combinada = Boolean(s.incluye_almacenaje && s.servicio !== "Almacenaje");

  const cotizarRespuesta = (tarifaId: string) => {
    if (!puedeCotizar) return;
    if (combinada) {
      const tarifa = tarifas.find((t) => t.id === tarifaId);
      if (tarifa?.modo === "Almacenaje") setAlmacenElegido(tarifaId);
      else setTransporteElegido(tarifaId);
      return;
    }
    navigate(rutaCotizarRespuesta(tarifaId, s));
  };
  const cotizarCombinada = () => {
    if (transporteElegido && almacenElegido) navigate(rutaCotizarRespuesta(transporteElegido, s, almacenElegido));
  };
  const seleccionadas = new Set([transporteElegido, almacenElegido].filter((id): id is string => Boolean(id)));
  return { combinada, seleccionadas, transporteElegido, almacenElegido, cotizarRespuesta, cotizarCombinada };
}
