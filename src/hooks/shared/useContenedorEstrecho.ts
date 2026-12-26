import { useCallback, useState } from "react";

/** El espacio útil depende de la barra lateral y del panel de actividad. */
export function useContenedorEstrecho(umbral: number) {
  const [estrecho, cambiar] = useState(false);
  const medir = useCallback((nodo: HTMLDivElement | null) => {
    if (!nodo) return;
    const inicial = nodo.getBoundingClientRect().width;
    if (inicial > 0) cambiar(inicial < umbral);
    const observador = new ResizeObserver(([entrada]) => {
      if (entrada.contentRect.width > 0) cambiar(entrada.contentRect.width < umbral);
    });
    observador.observe(nodo);
    return () => observador.disconnect();
  }, [umbral]);
  return { medir, estrecho };
}
