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
  fechaMovimiento?: string;
  importeBanco?: number;
  remanenteBanco?: number;
  remanenteAuxiliar?: number;
  referenciaBanco?: string | null;
  referenciaMovimiento?: string | null;
  estadoReferencia?: string;
  elegible?: boolean;
  estadoConciliacion?: string;
}

interface Resumen extends Aviso {
  accion: string;
  importe?: number;
  naturalezaPropuesta?: string;
  soportePropuesto?: string;
  remanenteBanco?: number;
  saldo?: number;
  saldoFinal?: number;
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

function incompletos(r: Resumen) {
  const pares = r.partidas ?? [];
  const signo = Math.sign(pares[0]?.importeBanco ?? 0);
  return r.modo !== "individuales" || !pares.length || pares.length > 10 || r.requiereAviso !== false ||
    r.saldo !== r.saldoFinal || new Set(pares.map(p => p.linea)).size !== pares.length ||
    new Set(pares.map(p => p.movimiento)).size !== pares.length ||
    pares.reduce((s, p) => s + Math.round(p.importe * 100), 0) !== Math.round((r.importe ?? 0) * 100) ||
    pares.some(p => p.elegible !== true || p.requiereAviso || p.estadoConciliacion === "Ignorado" ||
      p.fecha !== p.fechaMovimiento || p.importe <= 0 || p.importeBanco !== signo * p.importe ||
      p.remanenteBanco !== 0 || p.remanenteAuxiliar !== 0 || p.referenciaBanco === undefined ||
      p.referenciaMovimiento === undefined || p.estadoReferencia !== (
        p.referenciaBanco && p.referenciaMovimiento ? "coincide" : "incompleta"));
}

export function faltaExpediente(r: Resumen) {
  if (r.accion === "clasificar") return !r.naturalezaPropuesta || !r.soportePropuesto ||
    r.remanenteBanco == null || r.remanenteBanco < 0 || r.saldo !== r.saldoFinal;
  if (r.accion === "vinculos_individuales") return incompletos(r);
  if (r.accion !== "vinculos") return false;
  if (!r.partidas?.length || r.partidas.some(p => p.elegible === false || p.estadoConciliacion === "Ignorado")) return true;
  // Con varios depósitos cada línea tiene un aviso propio. El encabezado
  // agrega el estado, sin un identificador o una versión comunes.
  if (r.partidas.some(p => p.requiereAviso)) return r.estadoAviso !== "vigente" || !!avisoIncompleto(r.partidas);
  if (r.requiereAviso === undefined) return r.modo === "remesa";
  return r.requiereAviso && !vigente(r);
}

export function numeroVinculos({ resumen: r, acuse: a }: Decision) {
  if (a?.estado !== "registrada" || !r.partidas?.length) return 0;
  if (r.accion === "vinculos_individuales" ? incompletos(r) : r.accion !== "vinculos") return 0;
  const recibidos = a.vinculos ?? [];
  if (recibidos.length !== r.partidas.length || new Set(recibidos.map(v => v.id)).size !== recibidos.length) return 0;
  return r.partidas.every(p => recibidos.some(v => v.movimiento === p.movimiento &&
    v.linea === p.linea && v.importe === p.importe)) ? recibidos.length : 0;
}
