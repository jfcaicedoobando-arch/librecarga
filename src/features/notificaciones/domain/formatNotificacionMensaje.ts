/**
 * Formatea mensajes técnicos de `notificaciones_internas` para lectura humana.
 * En particular, los avisos de Handover se guardan con formato de tuberías
 * (`Cliente: X | Cliente FK: No | Terrestre N/A | ...`) desde el trigger SQL.
 */

const ES_HANDOVER_PIPE = /\|\s*Cliente FK:/i;
const ES_NA = /^N\/A$/i;
const SEGMENTOS_OMITIDOS = [
  /^N\/A$/i,
  /^Cliente FK:/i,
  /^Peso:\s*0(\.0+)?\s*kg$/i,
  /^Vol:\s*0(\.0+)?\s*m3$/i,
  /^Seguro:\s*No$/i,
];

function limpiarContenedor(segmento: string): string | null {
  const val = segmento.replace(/^Contenedor:\s*/i, "").trim();
  if (!val || /^N\/A(\s*x\d+)?$/i.test(val) || /^x?0$/i.test(val)) return null;
  return val;
}

function limpiarRuta(segmento: string): string | null {
  const [origen = "", destino = ""] = segmento.split("→").map((p) => p.trim());
  const oValido = Boolean(origen) && !ES_NA.test(origen);
  const dValido = Boolean(destino) && !ES_NA.test(destino);
  if (oValido && dValido) return `${origen} → ${destino}`;
  return oValido ? origen : dValido ? destino : null;
}

function limpiarSegmentoHandover(segmento: string): string | null {
  const s = segmento.trim();
  if (!s || SEGMENTOS_OMITIDOS.some((re) => re.test(s))) return null;
  if (/^Contenedor:\s*/i.test(s)) return limpiarContenedor(s);
  if (/^Seguro:\s*(Sí|Si)$/i.test(s)) return "Con seguro";
  if (s.includes("→")) return limpiarRuta(s);
  return s.replace(/\s+N\/A$/i, "").trim() || null;
}

export function formatNotificacionMensaje(mensaje: string | null | undefined): string {
  const raw = (mensaje ?? "").trim();
  if (!raw || !ES_HANDOVER_PIPE.test(raw)) return raw;

  const partes = raw.split("|").map((p) => p.trim());
  const esProspecto = partes.some((p) => /^Cliente FK:\s*No$/i.test(p));
  const limpias: string[] = [];

  for (const parte of partes) {
    if (/^Cliente:\s*/i.test(parte)) {
      const nombre = parte.replace(/^Cliente:\s*/i, "").trim();
      if (nombre && !ES_NA.test(nombre)) {
        limpias.push(esProspecto ? `${nombre} (prospecto)` : nombre);
      }
      continue;
    }
    const valor = limpiarSegmentoHandover(parte);
    if (valor) limpias.push(valor);
  }

  return limpias.length > 0 ? limpias.join(" · ") : raw;
}
