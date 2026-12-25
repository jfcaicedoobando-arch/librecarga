type Ruta = { id: string; puerto_origen_id: string; puerto_destino_id: string };

/** Una búsqueda por trayecto, con la misma prioridad de la primera ruta del catálogo. */
export function indiceRutas(rutas: readonly Ruta[]) {
  const origenes = new Map<string, Map<string, string>>();
  for (const { id, puerto_origen_id: origen, puerto_destino_id: destino } of rutas) {
    let destinos = origenes.get(origen);
    if (!destinos) {
      destinos = new Map();
      origenes.set(origen, destinos);
    }
    if (!destinos.has(destino)) destinos.set(destino, id);
  }
  return (origen: string, destino: string) => origenes.get(origen)?.get(destino);
}
