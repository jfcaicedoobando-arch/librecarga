import { useRef, type ChangeEvent } from "react";

type Seccion = "otras" | "pago" | "cobro" | "traspaso" | "reparto" | "naturaleza" | "soporte" | "detalle" | "aclaracion" | "historica";

/** Cada sección puede volver al valor inicial sin descartar las demás. */
export function useBorradorRevision(editar?: (sucia: boolean) => void) {
  const cambios = useRef(new Set<Seccion>());
  function marcar(seccion: Seccion, modificada: boolean) {
    if (modificada) cambios.current.add(seccion);
    else cambios.current.delete(seccion);
    editar?.(cambios.current.size > 0);
  }
  function capturar(e: Pick<ChangeEvent<HTMLElement>, "target">, nota: HTMLTextAreaElement | null) {
    const campo = e.target;
    if (campo === nota || campo.closest("[data-reparto], [data-clasificacion], [data-traspaso], [data-cobro-erp]")) return;
    if (campo instanceof HTMLTextAreaElement || (campo instanceof HTMLInputElement && campo.type !== "search")) {
      marcar("otras", true);
    }
  }
  const editarSeccion = (seccion: "pago" | "cobro" | "traspaso" | "reparto") =>
    (modificada: boolean) => marcar(seccion, modificada);
  return { marcar, capturar, editarSeccion };
}
