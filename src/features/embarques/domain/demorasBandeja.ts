/**
 * Bandeja de demoras: reúne las demoras de todos los embarques de la empresa
 * para que Administración revise avances sin abrir cada embarque.
 */
import type { TipoConceptoDemora } from "./demorasAutorizacion";

export type EstadoDemora = "pendiente" | "autorizada" | "rechazada";

export interface FilaBandeja {
  id: string; autorizacion_estado?: string | null; deleted_at?: string | null;
  moneda?: string | null; created_at?: string | null; updated_at?: string | null; embarque_id?: string | null;
  embarques?: { expediente?: string | null; cliente_nombre?: string | null } | null;
}

export interface DemoraBandeja {
  id: string; tipo: TipoConceptoDemora; estado: EstadoDemora; descripcion: string;
  monto: number; moneda: string; revision: string; fecha: string | null;
  embarqueId: string; expediente: string; cliente: string;
}

const ESTADOS: EstadoDemora[] = ["pendiente", "autorizada", "rechazada"];

function estadoValido(f: FilaBandeja): EstadoDemora | null {
  const e = ESTADOS.find((x) => x === f.autorizacion_estado) ?? null;
  // Rechazar manda a la papelera; las demás sólo cuentan si siguen vivas.
  if (!e || (e !== "rechazada" && f.deleted_at)) return null;
  return e;
}

export function formatearDescripcionDemora(descripcion: string | null | undefined): string {
  const texto = (descripcion ?? "").trim() || "Demora";
  return texto.replace(/\b1\s+días\b/gi, (m) => m.replace(/días/i, (d) => (d[0] === "D" ? "Día" : "día")));
}

export function aDemoraBandeja(f: FilaBandeja, tipo: TipoConceptoDemora, descripcion: string | null | undefined, monto: number | null | undefined): DemoraBandeja | null {
  const estado = estadoValido(f);
  if (!estado || !f.embarque_id) return null;
  const cliente = (f.embarques?.cliente_nombre ?? "").trim();
  const expediente = f.embarques?.expediente?.trim() || (cliente ? `Borrador · ${cliente}` : "Borrador");
  return {
    id: f.id, tipo, estado, descripcion: formatearDescripcionDemora(descripcion), monto: Number(monto ?? 0),
    moneda: f.moneda ?? "MXN", revision: f.updated_at ?? f.created_at ?? "", fecha: f.created_at ?? null, embarqueId: f.embarque_id,
    expediente, cliente,
  };
}

export function avanceDemoras(demoras: DemoraBandeja[]) {
  const cuenta = { pendiente: 0, autorizada: 0, rechazada: 0 };
  for (const d of demoras) cuenta[d.estado] += 1;
  const total = demoras.length;
  const revisadas = cuenta.autorizada + cuenta.rechazada;
  return { ...cuenta, total, porcentaje: total === 0 ? 0 : Math.round((revisadas / total) * 100) };
}

export interface GrupoEmbarque {
  embarqueId: string; expediente: string; cliente: string;
  demoras: DemoraBandeja[]; pendientes: number;
}

/** Agrupa por embarque; primero los que tienen más pendientes. */
export function agruparPorEmbarque(demoras: DemoraBandeja[]): GrupoEmbarque[] {
  const mapa = new Map<string, GrupoEmbarque>();
  for (const d of demoras) {
    const g = mapa.get(d.embarqueId) ?? { embarqueId: d.embarqueId, expediente: d.expediente, cliente: d.cliente, demoras: [], pendientes: 0 };
    g.demoras.push(d);
    if (d.estado === "pendiente") g.pendientes += 1;
    mapa.set(d.embarqueId, g);
  }
  return [...mapa.values()].sort((a, b) => b.pendientes - a.pendientes || a.expediente.localeCompare(b.expediente));
}
