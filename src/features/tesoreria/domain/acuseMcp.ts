// Proyección mínima de la decisión, independiente del transporte y de Zod.
interface Aviso {
  requiereAviso?: boolean;
  avisoId?: string | null;
  versionAviso?: number | null;
  estadoAviso?: string;
}

interface Vinculo {
  linea: string;
  movimiento: string;
  importe: number;
}

interface PartidaMcp extends Aviso, Vinculo {
  fecha: string;
  elegible?: boolean;
  estadoConciliacion?: string;
}

interface Resumen extends Aviso {
  accion: string;
  modo?: string;
  partidas?: PartidaMcp[];
}

interface Decision {
  resumen: Resumen;
  acuse: { estado: string; vinculos?: (Vinculo & { id: string })[] } | null;
}

function vigente(p: Aviso) {
  return !!p.avisoId && !!p.versionAviso && p.estadoAviso === "vigente";
}

export function avisoIncompleto(partidas: PartidaMcp[]) {
  return partidas.find(p => p.requiereAviso && (!vigente(p) || partidas.some(otra =>
    otra.linea === p.linea && (otra.avisoId !== p.avisoId || otra.versionAviso !== p.versionAviso))));
}

export function faltaExpediente(r: Resumen) {
  if (r.accion !== "vinculos") return false;
  if (!r.partidas?.length || r.partidas.some(p => p.elegible === false || p.estadoConciliacion === "Ignorado")) return true;
  // Con varios depósitos cada línea tiene un aviso propio. El encabezado
  // agrega el estado, sin un identificador o una versión comunes.
  if (r.partidas.some(p => p.requiereAviso)) return r.estadoAviso !== "vigente" || !!avisoIncompleto(r.partidas);
  if (r.requiereAviso === undefined) return r.modo === "remesa";
  return r.requiereAviso && !vigente(r);
}

export function numeroVinculos({ resumen: r, acuse: a }: Decision) {
  if (a?.estado !== "registrada" || r.accion !== "vinculos" || !r.partidas?.length) return 0;
  const recibidos = a.vinculos ?? [];
  if (recibidos.length !== r.partidas.length || new Set(recibidos.map(v => v.id)).size !== recibidos.length) return 0;
  return r.partidas.every(p => recibidos.some(v => v.movimiento === p.movimiento &&
    v.linea === p.linea && v.importe === p.importe)) ? recibidos.length : 0;
}
