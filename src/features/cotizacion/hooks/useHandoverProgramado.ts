import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hoyMx } from "@/lib/date/mx";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { colorBanderaHandover, tarifaYaInicia } from "../domain/handoverProgramado";
import { cotizaciones } from "../queryKeys";
import {
  fetchHandoversPendientes, fetchInicioTarifa, pasarAHandover, programarHandover,
} from "../services/handoverProgramado";

export interface CotizacionProgramada {
  id: string;
  estado: string;
  tarifa_id?: string | null;
  fecha_estimada_operacion?: string | null;
  handover_liberado_at?: string | null;
}

export function useHandoversPendientes() {
  return useQuery({
    queryKey: cotizaciones.handoverPendiente,
    queryFn: fetchHandoversPendientes,
    staleTime: 30_000,
  });
}

export function useHandoverProgramado(cotizacion: CotizacionProgramada) {
  const qc = useQueryClient();
  const tarifaId = cotizacion.tarifa_id ?? null;
  const inicio = useQuery({
    queryKey: cotizaciones.inicioTarifa(tarifaId),
    queryFn: () => fetchInicioTarifa(tarifaId),
    enabled: Boolean(tarifaId) && cotizacion.estado === "Aceptada",
  });
  const fechaGuardada = cotizacion.fecha_estimada_operacion ?? null;
  const [fecha, setFecha] = useState(fechaGuardada ?? "");
  const refrescar = () => Promise.all([
    qc.invalidateQueries({ queryKey: cotizaciones.all }),
    qc.invalidateQueries({ queryKey: cotizaciones.handoverPendiente }),
  ]);
  const guardar = useMutation({
    mutationFn: () => programarHandover(cotizacion.id, fecha),
    onSuccess: async () => { notifySuccess(undefined, { title: "Fecha estimada de operación guardada" }); await refrescar(); },
    onError: (error) => notifyError(undefined, { title: "No se pudo guardar la fecha", error, method: "COT_PROGRAMAR_HANDOVER" }),
  });
  const pasar = useMutation({
    mutationFn: () => pasarAHandover(cotizacion.id),
    onSuccess: async () => { notifySuccess(undefined, { title: "Cotización pasada a handover" }); await refrescar(); },
    onError: (error) => notifyError(undefined, { title: "No se pudo pasar a handover", error, method: "COT_PASAR_HANDOVER" }),
  });

  const inicioTarifa = inicio.data ?? null;
  const hoy = hoyMx();
  if (cotizacion.estado !== "Aceptada" || cotizacion.handover_liberado_at) return null;
  const tarifaFutura = !tarifaYaInicia(inicioTarifa, hoy);
  if (!fechaGuardada && !tarifaFutura) return null;
  const color = fechaGuardada ? colorBanderaHandover(fechaGuardada, hoy) : "amarillo";
  const puedePasar = Boolean(fechaGuardada) && !tarifaFutura;
  return { fecha, setFecha, fechaGuardada, inicioTarifa, color, puedePasar, guardar, pasar };
}
