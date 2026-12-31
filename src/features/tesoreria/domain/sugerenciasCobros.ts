import { elegible, libre, resto, type Apunte, type Linea } from "./evidencia";
import type { PagoLibro } from "./libroPagos";
import { porCliente, type Candidato } from "./candidatosCobros";
import { candidatoConRep } from "./soporteRep";

export interface GrupoCobros {
  clave: string;
  cliente: string;
  fechas: string[];
  folios: string[];
  mencionados: number;
  referencia: boolean;
  montos: Record<string, string>;
}
const MAX_OPCIONES = 5;
const MAX_COMBINACIONES = 16_384;
const MAX_POR_CLIENTE = 12;

function identificar(grupo: Candidato[], l: Linea): GrupoCobros {
  const cobros = grupo.flatMap(c => c.cobros);
  const folios = cobros.map(p => String(p.documento_folio));
  const ref = l.referencia.trim().toUpperCase();
  const tokens = new Set((ref + " " + l.concepto.toUpperCase()).split(/[^A-Z0-9]+/).map(t => t.replace(/^0+/, "")));
  tokens.delete("");
  const mencionados = folios.filter(f => tokens.has(f.toUpperCase()) || tokens.has(f.toUpperCase().replace(/^F?0*/, ""))).length;
  const referencia = !!ref && grupo.every(c => c.apunte.referencia.trim().toUpperCase() === ref);
  const montos = Object.fromEntries(grupo.map(c => [c.apunte.id, String(libre(c.apunte) / 100)]));
  const fechas = [...new Set(cobros.map(p => p.fecha))].sort();
  const clave = JSON.stringify([l.id, l.versionLinea, l.referencia, l.fecha, grupo.map(c =>
    [c.apunte.id, c.apunte.fecha, c.apunte.version, c.apunte.versionSaldo, c.apunte.referencia, libre(c.apunte), c.clienteId,
      c.cobros.map(p => [p.id, p.lote_id, p.documento_id, p.documento_folio, p.monto]).sort()])]);
  return { cliente: String(cobros[0].contraparte), fechas, folios, mencionados, referencia, montos, clave };
}

// Prioriza el mismo día. Si hay otras fechas, el grupo entero necesita extracto y REP.
function opcionesGrupo(candidatos: Candidato[], l: Linea) {
  const delDia = candidatos.filter(c => c.apunte.fecha === l.fecha);
  const conRep = new Set(candidatos.filter(c => candidatoConRep(l, c)));
  const lista = [...delDia, ...candidatos.filter(c => c.apunte.fecha !== l.fecha && conRep.has(c))];
  const permitido = (grupo: Candidato[]) => grupo.every(c => c.apunte.fecha === l.fecha) || grupo.every(c => conRep.has(c));
  return { lista: lista.slice(0, MAX_POR_CLIENTE), truncado: lista.length > MAX_POR_CLIENTE, permitido };
}

// Subconjuntos sin recursión y con límites globales. Un empate nunca decide por el usuario.
export function sugerirCobros(l: Linea, opciones: Apunte[], pagos: PagoLibro[], moneda: string, cuenta: string) {
  const grupos: GrupoCobros[] = [];
  if (!l.versionLinea || !pagos.length) return { grupos, incompleta: false };
  const pendiente = resto(l);
  const elegibles = opciones.filter(m => elegible(m) && l.importe > 0 && m.importe > 0
    && m.aplicado >= 0 && libre(m) > 0 && libre(m) <= pendiente);
  let incompleta = false, intentos = 0;
  for (const candidatos of porCliente(elegibles, pagos, moneda, cuenta).values()) {
    const { lista, truncado, permitido } = opcionesGrupo(candidatos, l);
    if (truncado) incompleta = true;
    for (let mask = 1; mask < 2 ** lista.length; mask++) {
      if (++intentos > MAX_COMBINACIONES || grupos.length === MAX_OPCIONES) return { grupos, incompleta: true };
      const grupo = lista.filter((_, i) => mask & (1 << i));
      if (grupo.length === 1 && grupo[0].cobros.length === 1) continue;
      if (grupo.reduce((s, c) => s + libre(c.apunte), 0) !== pendiente || !permitido(grupo)) continue;
      grupos.push(identificar(grupo, l));
    }
  }
  return { grupos, incompleta };
}
