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

function restaurarFoco(id: string, lista: HTMLElement) {
  const dialogo = document.activeElement?.closest('[role="alertdialog"]');
  const enfocar = () => (document.getElementById(id) ?? lista).focus();
  const recuperar = () => { if (document.activeElement === document.body) enfocar(); };
  // El listado cambia de tarjetas a tabla y el diálogo puede soltar el foco tras la animación.
  const cambios = new MutationObserver(recuperar);
  cambios.observe(lista, { childList: true, subtree: true });
  if (dialogo?.parentNode) cambios.observe(dialogo.parentNode, { childList: true });
  enfocar();
  const trasDialogo = window.setTimeout(recuperar, 0);
  const fin = window.setTimeout(() => cambios.disconnect(), 400);
  return () => { cambios.disconnect(); window.clearTimeout(fin); window.clearTimeout(trasDialogo); };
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
    const lista = document.getElementById(detalleId + "-lista");
    if (lista) return restaurarFoco(id, lista);
  }, [seleccion, detalleId]);
  return { q, error, errorConsulta, seleccion, filtro, setFiltro, marcados, marcar, descargar, accion, seleccionar,
    filtroId, movil, expandir, mostrar, busqueda, setBusqueda, detalleId, enfocarDetalle };
}

export function filtrarRevision(datos: Parameters<typeof propuestas>[0], mes: string, revision: ReturnType<typeof useRevisionBancaria>) {
  const { seleccion, filtro, setFiltro, marcados, marcar, seleccionar, busqueda } = revision;
  const filas = propuestas(datos);
  const enAclaracion = (r: typeof filas[number]) => !!r.linea.revision?.aclaracion;
  const porEstado = filas.filter(r => !filtro || (filtro === "Aclaración" ? enAclaracion(r) : r.estado === filtro));
  const coincide = ({ linea }: typeof filas[number]) =>
    coincideBusquedaBancaria(busqueda, linea.importe, linea.referencia, linea.concepto);
  const visible = porEstado.filter(coincide);
  const cambiarFiltro = (valor: string) => {
    const aplicar = () => { setFiltro(valor); marcar([]); };
    if (seleccion) seleccionar("", aplicar);
    else aplicar();
  };
  const activa = filas.find((x) => x.linea.id === seleccion && x.linea.fecha.startsWith(`${mes}-`));
  // Un alta cambia la fila de Pendiente a Vinculada. Conserva el acuse sin alterar el filtro.
  const abierta = !!activa && (visible.includes(activa) ||
    (activa.linea.revision?.naturaleza === "Traspaso" && coincide(activa)));
  const porAplicar = filas.filter(x => x.pendiente > 0 && x.estado !== "Histórica").length;
  const elegidas = visible.flatMap((x) =>
    x.exacto && marcados.includes(clavePropuesta(x.linea, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  return { filas, visible, enAclaracion, cambiarFiltro, activa, abierta, porAplicar, elegidas };
}
