import { notifyError } from "@/lib/ui/appFeedback";
import { useState } from "react";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { consultarContrapartes, descargarOriginal, ErrorBanco, guardar, revisar } from "../services/evidencia";
import { fetchEstadoCuentaBancario } from "../services/estadoCuenta";
import type { AccionBanco } from "../domain/evidencia";

export function useContrapartes(cuenta: string, linea: string) {
  const sesion = captureAuthDataScope();
  return useQuery({
    queryKey: consultaTesoreria(tesoreria.contrapartes(cuenta, linea), sesion),
    gcTime: 0,
    queryFn: async () => {
      sesion.assertCurrent();
      const datos = await consultarContrapartes(cuenta, linea);
      sesion.assertCurrent();
      return datos;
    },
    retry: false,
  });
}

export function useApuntesHistorialBancario(cuenta: string, desde?: string, hasta?: string) {
  const sesion = captureAuthDataScope();
  return useQuery({
    queryKey: consultaTesoreria([...tesoreria.estadoCuenta(cuenta, desde ?? "", hasta ?? ""), "historial"], sesion),
    enabled: !!desde && !!hasta,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const datos = await fetchEstadoCuentaBancario(cuenta, desde!, hasta!);
      sesion.assertCurrent();
      return datos.movimientos;
    },
  });
}

export function useRevisionMes(cuenta: string, mes: string, lineaInicial?: string) {
  const cliente = useQueryClient();
  const sesion = captureAuthDataScope();
  const q = useQuery({
    queryKey: consultaTesoreria(tesoreria.evidencias(cuenta, mes), sesion),
    gcTime: 0,
    queryFn: async () => {
      sesion.assertCurrent();
      const datos = await revisar(cuenta, mes);
      sesion.assertCurrent();
      return datos;
    },
    retry: false,
  });
  const [seleccion, setSeleccion] = useState(lineaInicial ?? "");
  const [filtro, setFiltro] = useState("");
  const [marcados, marcar] = useState<string[]>([]);
  const descargar = useMutation({
    onError: (error) => sesion.isCurrent() && notifyError(undefined, { title: "No se pudo descargar el original bancario", error }),
    mutationFn: ({ id, archivo }: { id: string; archivo: string }) => {
      sesion.assertCurrent();
      return descargarOriginal(cuenta, id, archivo);
    },
  });
  const accion = useMutation({
    onError: (error) => sesion.isCurrent() && notifyError(undefined, { title: "No se pudo guardar la revisión bancaria", error }),
    mutationFn: ({ tipo, datos }: { tipo: AccionBanco; datos: object }) => {
      sesion.assertCurrent();
      return guardar(cuenta, tipo, datos);
    },
    onSettled: async (_, fallo, { tipo }) => {
      if (!sesion.isCurrent()) return;
      marcar([]);
      if (tipo === "traspasar" || tipo === "separar") {
        await cliente.invalidateQueries({ queryKey: tesoreria.all });
      } else {
        await Promise.all([
          q.refetch(),
          ...(!fallo && (tipo === "confirmar" || tipo === "revertir")
            ? [cliente.invalidateQueries({ queryKey: tesoreria.vinculosPdfAll })]
            : []),
        ]);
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
