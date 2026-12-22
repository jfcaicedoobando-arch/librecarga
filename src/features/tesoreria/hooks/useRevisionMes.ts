import { notifyError } from "@/lib/ui/appFeedback";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tesoreria } from "../queryKeys";
import { consultarContrapartes, descargarOriginal, ErrorBanco, guardar, revisar } from "../services/evidencia";
import type { AccionBanco } from "../domain/evidencia";

export function useContrapartes(cuenta: string, linea: string) {
  return useQuery({
    queryKey: tesoreria.contrapartes(cuenta, linea),
    queryFn: () => consultarContrapartes(cuenta, linea),
    retry: false,
  });
}

export function useRevisionMes(cuenta: string, mes: string) {
  const cliente = useQueryClient();
  const q = useQuery({
    queryKey: tesoreria.evidencias(cuenta, mes),
    queryFn: () => revisar(cuenta, mes),
    retry: false,
  });
  const [seleccion, setSeleccion] = useState("");
  const [filtro, setFiltro] = useState("");
  const [marcados, marcar] = useState<string[]>([]);
  const descargar = useMutation({
    onError: (error) => notifyError(undefined, { title: "No se pudo descargar el original bancario", error }),
    mutationFn: ({ id, archivo }: { id: string; archivo: string }) => descargarOriginal(cuenta, id, archivo),
  });
  const accion = useMutation({
    onError: (error) => notifyError(undefined, { title: "No se pudo guardar la revisión bancaria", error }),
    mutationFn: ({ tipo, datos }: { tipo: AccionBanco; datos: object }) => guardar(cuenta, tipo, datos),
    onSettled: async (_, fallo, { tipo }) => {
      marcar([]);
      if (!fallo) setSeleccion("");
      if (tipo === "traspasar" || tipo === "separar") {
        await cliente.invalidateQueries({ queryKey: tesoreria.all });
      } else {
        await q.refetch();
      }
    },
  });
  const error =
    accion.error instanceof ErrorBanco
      ? accion.error.message
      : "Actualiza y comprueba importes, periodo y permisos.";
  const errorConsulta = q.error instanceof ErrorBanco ? q.error.message : "Comprueba los permisos y el periodo.";
  return {
    q,
    error,
    errorConsulta,
    seleccion,
    setSeleccion,
    filtro,
    setFiltro,
    marcados,
    marcar,
    descargar,
    accion,
  };
}
