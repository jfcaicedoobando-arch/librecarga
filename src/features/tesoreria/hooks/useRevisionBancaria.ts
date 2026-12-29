import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { coincideBusquedaBancaria } from "../domain/busquedaBancaria";
import { clavePropuesta, partida, propuestas } from "../domain/evidencia";
import type { NavegacionBancaria } from "./useNavegacionBancaria";
import { useRevisionMes } from "./useRevisionMes";

export interface ParametrosRevision {
  cuenta: string;
  mes: string;
  lineaInicial?: string;
  navegacion?: NavegacionBancaria;
}

export function useRevisionBancaria({ cuenta, mes, lineaInicial, navegacion }: ParametrosRevision) {
  const filtroId = useId();
  const movil = useIsMobile();
  const [expandir, mostrar] = useState(false);
  const [busqueda, setBusqueda] = useState(navegacion?.inicial?.busqueda ?? "");
  const detalleId = useId();
  const enfocarDetalle = useCallback((nodo: HTMLElement | null) => {
    nodo?.focus({ preventScroll: true });
    nodo?.scrollIntoView?.({ block: "start" });
  }, []);
  const focoAlCerrar = useRef<string>(null);
  const { q, error, errorConsulta, seleccion: local, setSeleccion, filtro, setFiltro, marcados, marcar, descargar, accion } =
    useRevisionMes(cuenta, mes, lineaInicial, navegacion?.inicial?.filtro);
  const seleccion = navegacion?.cambiarLinea ? lineaInicial : local;
  useLayoutEffect(() => { navegacion?.guardar({ busqueda, filtro }); }, [busqueda, filtro, navegacion]);
  const seleccionar = (id: string, alCambiar?: () => void) => {
    const cambiar = () => {
      alCambiar?.();
      if (!id && seleccion) focoAlCerrar.current = `${detalleId}-${seleccion}`;
      if (!accion.isPending) accion.reset();
      if (navegacion?.cambiarLinea) navegacion.cambiarLinea(id);
      else setSeleccion(id);
    };
    if (navegacion && seleccion !== id) navegacion.salir(cambiar);
    else cambiar();
  };
  useLayoutEffect(() => {
    if (seleccion || !focoAlCerrar.current) return;
    const id = focoAlCerrar.current;
    focoAlCerrar.current = null;
    document.getElementById(id)?.focus();
    const restaurar = window.setTimeout(() => document.getElementById(id)?.focus(), 0);
    return () => window.clearTimeout(restaurar);
  }, [seleccion]);
  return { q, error, errorConsulta, seleccion, filtro, setFiltro, marcados, marcar, descargar, accion, seleccionar,
    filtroId, movil, expandir, mostrar, busqueda, setBusqueda, detalleId, enfocarDetalle };
}

export function filtrarRevision(datos: Parameters<typeof propuestas>[0], mes: string, revision: ReturnType<typeof useRevisionBancaria>) {
  const { seleccion, filtro, setFiltro, marcados, marcar, seleccionar, busqueda } = revision;
  const filas = propuestas(datos);
  const enAclaracion = (r: typeof filas[number]) => !!r.linea.revision?.aclaracion;
  const porEstado = filas.filter(r => !filtro || (filtro === "Aclaración" ? enAclaracion(r) : r.estado === filtro));
  const visible = porEstado.filter(({ linea }) =>
    coincideBusquedaBancaria(busqueda, linea.importe, linea.referencia, linea.concepto));
  const cambiarFiltro = (valor: string) => {
    const aplicar = () => { setFiltro(valor); marcar([]); };
    if (seleccion) seleccionar("", aplicar);
    else aplicar();
  };
  const activa = filas.find((x) => x.linea.id === seleccion && x.linea.fecha.startsWith(`${mes}-`));
  const abierta = !!activa && visible.includes(activa);
  const porAplicar = filas.filter(x => x.pendiente > 0 && x.estado !== "Histórica").length;
  const elegidas = visible.flatMap((x) =>
    x.exacto && marcados.includes(clavePropuesta(x.linea, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  return { filas, visible, enAclaracion, cambiarFiltro, activa, abierta, porAplicar, elegidas };
}
