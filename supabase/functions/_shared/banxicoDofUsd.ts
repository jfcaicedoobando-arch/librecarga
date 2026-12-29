/** SIDOF, indicador 158, fecha de publicación. Banxico SF60653, fecha de liquidación.
 * https://sidof.segob.gob.mx/datos_abiertos
 * https://www.banxico.org.mx/tipcamb/tipCamMIAction.do
 */
export const SERIE_USD = "SF60653";
const INDICADOR_USD = 158;
const DIA = 86_400_000;
export const RANGO_DIAS = 10;
const VIGENCIA_DIAS = 7; // Mismo límite que el validador fiscal del REP.

type Publicacion = { fechaAplicada: string; tc: number };
type Registro = Record<string, unknown>;

function objeto(value: unknown): value is Registro {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function valorUsd(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,2}(?:\.\d{1,4}0{0,2})?$/.test(value)) return null;
  const tc = Number(value);
  return tc >= 5 && tc <= 40 ? tc : null;
}

function fechaSidof(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).split("-").reverse().join("-");
}

function leerIndicadores(data: unknown): unknown[] | null {
  if (!objeto(data) || data.messageCode !== 200 || data.response !== "OK") return null;
  const filas = data.ListaIndicadores;
  if (!Array.isArray(filas) || !filas.length || filas.length !== data.TotalIndicadores || filas.length > RANGO_DIAS) return null;
  return filas;
}

function leerIndicador(fila: unknown, dia: number): (Publicacion & { id: number }) | null {
  if (!objeto(fila) || fila.codTipoIndicador !== INDICADOR_USD || typeof fila.fecha !== "string") return null;
  const id = fila.codIndicador;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return null;
  if (!/^\d{2}-\d{2}-\d{4}$/.test(fila.fecha)) return null;
  const fechaAplicada = fila.fecha.split("-").reverse().join("-");
  const ms = Date.parse(fechaAplicada);
  if (!Number.isFinite(ms) || fechaSidof(ms) !== fila.fecha || ms < dia - RANGO_DIAS * DIA || ms >= dia) return null;
  const tc = valorUsd(fila.valor);
  return tc === null ? null : { fechaAplicada, tc, id };
}

/** SIDOF devuelve DD-MM-YYYY e incluye las dos fechas de la consulta. */
export function publicacionUsd(data: unknown, pago: string): Publicacion | null {
  const dia = Date.parse(pago);
  if (!Number.isFinite(dia) || new Date(dia).toISOString().slice(0, 10) !== pago) return null;
  const filas = leerIndicadores(data);
  if (!filas) return null;
  const fechas = new Set<string>();
  const ids = new Set<number>();
  let ultima: Publicacion | null = null;
  for (const fila of filas) {
    const valor = leerIndicador(fila, dia);
    if (!valor || ids.has(valor.id) || fechas.has(valor.fechaAplicada)) return null;
    const { id, fechaAplicada, tc } = valor;
    ids.add(id);
    fechas.add(fechaAplicada);
    if (!ultima || fechaAplicada > ultima.fechaAplicada) ultima = { tc, fechaAplicada };
  }
  return ultima && dia - Date.parse(ultima.fechaAplicada) <= VIGENCIA_DIAS * DIA ? ultima : null;
}

export async function consultarSidof(pago: string, signal?: AbortSignal): Promise<Publicacion | null> {
  const dia = Date.parse(pago);
  const rango = fechaSidof(dia - RANGO_DIAS * DIA) + "/" + fechaSidof(dia - DIA);
  const url = `https://sidof.segob.gob.mx/dof/sidof/indicadores/${INDICADOR_USD}/${rango}`;
  const res = await fetch(url, { headers: { Accept: "application/json" }, redirect: "error", signal });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`SIDOF USD ${res.status}`);
  }
  return publicacionUsd(await res.json(), pago);
}

/** El DOF es la fuente. Si hay dato de liquidación debe ser del día objetivo y coincidir. */
export function cotejarLiquidacion(data: unknown, pago: string, tc: number): boolean {
  if (data === undefined) return true;
  if (!objeto(data) || !objeto(data.bmx)) return false;
  const series = data.bmx.series;
  if (!Array.isArray(series) || series.length !== 1 || series[0]?.idSerie !== SERIE_USD) return false;
  const datos = series[0].datos;
  if (!Array.isArray(datos)) return false;
  if (datos.length === 0) return true;
  if (datos.length !== 1 || datos[0]?.fecha !== pago.split("-").reverse().join("/")) return false;
  return datos[0].dato === "N/E" || valorUsd(datos[0].dato) === tc;
}
