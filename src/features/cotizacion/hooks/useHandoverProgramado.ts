import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { hoyMx } from "@/lib/date/mx";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { colorBanderaHandover, tarifaYaInicia } from "../domain/handoverProgramado";
import { cotizaciones } from "../queryKeys";
import {
  fetchHandoversPendientes, fetchEstadoHandover, pasarAHandover, programarHandover,
} from "../services/handoverProgramado";

export interface CotizacionProgramada {
  id: string;
  estado: string;
  updated_at?: string;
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

export function useEstadoProgramacion(c: CotizacionProgramada) {
  const tarifaId = c.tarifa_id ?? null;
  const aplica = Boolean(tarifaId) && c.estado === "Aceptada" && !c.handover_liberado_at;
  const estado = useQuery({
    queryKey: cotizaciones.estadoHandover(c.id, tarifaId, c.updated_at),
    queryFn: () => fetchEstadoHandover(c.id),
    enabled: aplica,
  });
  const pendiente = aplica && (estado.isError || estado.isPending || estado.data.pendiente);
  return { estado, pendiente };
}

function useEditorFecha(guardada: string | null) {
  const [edicion, editar] = useState<{ base: string | null; valor: string } | null>(null);
  const conflicto = edicion !== null && edicion.base !== guardada && edicion.valor !== guardada;
  const descartar = () => editar(null);
  return {
    fecha: edicion?.valor ?? guardada ?? "",
    setFecha: (valor: string) => editar(valor === guardada ? null : { base: guardada, valor }),
    conflicto, descartar, editando: edicion !== null,
  };
}

export function useHandoverProgramado(cotizacion: CotizacionProgramada) {
  const qc = useQueryClient();
  const { estado, pendiente } = useEstadoProgramacion(cotizacion);
  const fechaGuardada = cotizacion.fecha_estimada_operacion ?? null;
  const editor = useEditorFecha(fechaGuardada);
  const refrescar = () => Promise.all([
    qc.invalidateQueries({ queryKey: cotizaciones.all }),
    qc.invalidateQueries({ queryKey: cotizaciones.handoverPendiente }),
    qc.invalidateQueries({ queryKey: queryKeys.embarques.byCotizacion(cotizacion.id) }),
  ]);
  const guardar = useMutation({
    mutationFn: () => programarHandover(cotizacion.id, editor.fecha, fechaGuardada),
    onSuccess: async () => {
      notifySuccess(undefined, { title: "Fecha estimada de operación guardada" });
      await refrescar();
      editor.descartar();
    },
    onError: async (error) => {
      notifyError(undefined, { title: "No se pudo guardar la fecha", error, method: "COT_PROGRAMAR_HANDOVER" });
      await refrescar();
    },
  });
  const pasar = useMutation({
    mutationFn: () => pasarAHandover(cotizacion.id),
    onSuccess: async () => { notifySuccess(undefined, { title: "Cotización pasada a handover" }); await refrescar(); },
    onError: (error) => notifyError(undefined, { title: "No se pudo pasar a handover", error, method: "COT_PASAR_HANDOVER" }),
  });
  if (!pendiente) return null;
  const inicioTarifa = estado.data?.inicio ?? null;
  const hoy = hoyMx();
  const color = fechaGuardada ? colorBanderaHandover(fechaGuardada, hoy) : "amarillo";
  const puedePasar = Boolean(fechaGuardada) && Boolean(inicioTarifa) && tarifaYaInicia(inicioTarifa, hoy) && !editor.editando;
  return { ...editor, fechaGuardada, inicioTarifa, color, puedePasar, guardar, pasar, estado };
}
