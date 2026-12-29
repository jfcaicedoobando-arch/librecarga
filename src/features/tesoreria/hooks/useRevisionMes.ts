import { notifyError } from "@/lib/ui/appFeedback";
import { useState } from "react";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { consultarContrapartes, descargarOriginal, ErrorBanco, guardar, revisar } from "../services/evidencia";
import { fetchEstadoCuentaBancario } from "../services/estadoCuenta";
import { fetchLibroPagos } from "../services/libroPagos";
import { identificarCobros } from "../domain/cobroVigente";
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
      if (datos.cuenta_id !== cuenta) return [];
      if (!sesion.organizationId || !datos.movimientos.some(m => m.pago_factura_id)) return datos.movimientos;
      // El libro complementa el concepto. Si no está disponible se conserva el apunte original.
      const libro = await fetchLibroPagos(desde!, hasta!, sesion.organizationId).catch(() => null);
      sesion.assertCurrent();
      return libro ? identificarCobros(datos, libro.pagos).movimientos : datos.movimientos;
    },
  });
}

export function useMovimientosMes(cuenta: string, mes: string, revisionLote?: string) {
  const sesion = captureAuthDataScope();
  const llave = tesoreria.evidencias(cuenta, mes);
  return useQuery({
    queryKey: consultaTesoreria(revisionLote ? [...llave, "lote", revisionLote] : llave, sesion),
    gcTime: 0,
    queryFn: async () => {
      sesion.assertCurrent();
      const datos = await revisar(cuenta, mes);
      sesion.assertCurrent();
      return datos;
    },
    retry: false,
  });
}

export function useRevisionMes(cuenta: string, mes: string, lineaInicial?: string, filtroInicial = "") {
  const cliente = useQueryClient();
  const sesion = captureAuthDataScope();
  const q = useMovimientosMes(cuenta, mes);
  const [seleccion, setSeleccion] = useState(lineaInicial ?? "");
  const [filtro, setFiltro] = useState(filtroInicial);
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
