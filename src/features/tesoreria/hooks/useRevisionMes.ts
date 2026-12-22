import { notifyError } from "@/lib/ui/appFeedback";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { tesoreria } from "../queryKeys";
import { descargarOriginal, guardar, revisar } from "../services/evidencia";

export function useRevisionMes(cuenta: string, mes: string) {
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
    mutationFn: ({ tipo, datos }: { tipo: "confirmar" | "clasificar" | "revertir"; datos: object }) =>
      guardar(cuenta, tipo, datos),
    onSettled: async () => {
      marcar([]);
      setSeleccion("");
      await q.refetch();
    },
  });
  return { q, seleccion, setSeleccion, filtro, setFiltro, marcados, marcar, descargar, accion };
}
