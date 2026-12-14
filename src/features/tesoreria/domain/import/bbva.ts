/**
 * Parser del estado de cuenta BBVA México (Bancomer / Net Cash).
 *
 * Acepta `.xlsx` y `.csv`. Detecta el header automáticamente buscando
 * cabeceras típicas en español: FECHA, DESCRIPCION/CONCEPTO, REFERENCIA,
 * CARGO/RETIRO, ABONO/DEPOSITO, SALDO.
 *
 * Normaliza:
 *  - Fechas en DD/MM/YYYY (con o sin separador) o DD-MMM-YYYY → ISO YYYY-MM-DD.
 *  - Montos con comas / signos / paréntesis → number positivo.
 *  - Calcula una huella por fecha, concepto, referencia, cargo y abono para
 *    evitar duplicados al re-importar el mismo periodo. N32 (Ola 4): la 2ª+
 *    ocurrencia del mismo hash DENTRO del archivo recibe sufijo ordinal
 *    determinista, para no colapsar movimientos reales idénticos.
 *
 * Defecto 3: devuelve además las filas descartadas (`ilegibles`) y el conteo de
 * filas sin importe, para que la UI nunca afirme una importación completa
 * sobre un archivo parcialmente leído.
 */
import {
  HEADERS_ABONO,
  HEADERS_CARGO,
  HEADERS_CONCEPTO,
  HEADERS_FECHA,
  HEADERS_REF,
  HEADERS_SALDO,
  findColIdx,
  norm,
} from "./bbva.parsers";
import { sha1 } from "./bbva.parsers";
import { PREFIJO_HUELLA_BBVA } from "./bbva.huella";
import { clasificarFila, type ColIdx, type FilaDescartada, type MovimientoParseado } from "./bbva.filas";
import { leerArchivoTexto } from "@/lib/io/readFileText";
import { readWorkbook } from "@/lib/xlsx/readWorkbook";
import Papa from "papaparse";
import { logger } from "@/lib/observability/logger";

export type { MovimientoParseado, FilaDescartada };

export interface ResultadoParseoBbva {
  movimientos: MovimientoParseado[];
  /** Filas con dato ilegible: bloquean la importación. */
  ilegibles: FilaDescartada[];
  /** Filas legibles sin cargo ni abono (subtotales, saldos informativos). */
  sinImporte: number;
}

function findHeaderRow(rows: unknown[][]): number {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const ups = rows[i].map((c) => norm(String(c ?? "")));
    const hasFecha = ups.some((c) => HEADERS_FECHA.includes(c));
    const hasConcepto = ups.some((c) => HEADERS_CONCEPTO.includes(c));
    const hasMonto = ups.some((c) => HEADERS_CARGO.includes(c)) || ups.some((c) => HEADERS_ABONO.includes(c));
    if (hasFecha && hasConcepto && hasMonto) return i;
  }
  return -1;
}

/**
 * N33 (Ola 4): heurística anti-MM/DD. En un archivo DD/MM real el segundo
 * componente (mes) nunca pasa de 12; si la mayoría de las filas lo supera,
 * el archivo casi seguro viene en MM/DD y seguir importaría fechas cambiadas
 * silenciosamente en todas las filas con día ≤12.
 */
function detectarFormatoMmDd(rows: unknown[][], colFecha: number, desdeFila: number): boolean {
  let total = 0;
  let sospechosas = 0;
  for (let r = desdeFila; r < rows.length; r++) {
    const raw = rows[r]?.[colFecha];
    if (typeof raw !== "string") continue;
    const m = raw.trim().match(/^\d{1,2}[/-](\d{1,2})[/-]\d{2,4}$/);
    if (!m) continue;
    total++;
    if (Number(m[1]) > 12) sospechosas++;
  }
  return total > 0 && sospechosas > total / 2;
}

/**
 * N32 (Ola 4): dos movimientos reales idénticos el mismo día (comisión + IVA,
 * dos nóminas del mismo importe con referencia vacía) generaban el mismo
 * hash_dedupe y el upsert descartaba el segundo silenciosamente.
 *
 * Sin tocar el hash base (cambiarlo re-importaría TODOS los históricos como
 * nuevos), la 2ª/3ª… ocurrencia dentro del MISMO archivo recibe un sufijo
 * ordinal determinista: mismo archivo → mismos hashes → la re-importación
 * sigue siendo idempotente.
 */
async function desambiguarColisiones(
  movimientos: MovimientoParseado[],
): Promise<MovimientoParseado[]> {
  const vistos = new Map<string, number>();
  let colisiones = 0;
  for (const m of movimientos) {
    const n = vistos.get(m.hash_dedupe) ?? 0;
    vistos.set(m.hash_dedupe, n + 1);
    if (n === 0) continue;
    colisiones++;
    const base = m.hash_dedupe;
    const ordinal = await sha1(base + "|fila-" + (n + 1));
    m.hash_dedupe = base.startsWith(PREFIJO_HUELLA_BBVA) ? PREFIJO_HUELLA_BBVA + ordinal : ordinal;
  }
  if (colisiones > 0) {
    logger.warn("bbva", "movimientos idénticos en el mismo archivo: se conservan con hash ordinal", { colisiones });
  }
  return movimientos;
}

async function filasAMovimientos(rows: unknown[][], csv = false): Promise<ResultadoParseoBbva> {
  const headerIdx = findHeaderRow(rows);
  if (headerIdx < 0) {
    throw new Error("No se encontraron encabezados FECHA / DESCRIPCION / CARGO en el archivo BBVA.");
  }
  const headers = rows[headerIdx].map((c) => String(c ?? ""));
  const normalizados = headers.map(norm);
  for (const [nombre, alias] of [["cargo", HEADERS_CARGO], ["abono", HEADERS_ABONO], ["saldo", HEADERS_SALDO]] as const) {
    const columnas = normalizados.filter((columna) => alias.includes(columna));
    if (columnas.length > 1) {
      throw new Error(`El archivo contiene varias columnas de ${nombre} (${columnas.join(", ")}). Deja sólo una y vuelve a importar.`);
    }
  }
  const idx: ColIdx = {
    fecha: findColIdx(headers, HEADERS_FECHA),
    conc: findColIdx(headers, HEADERS_CONCEPTO),
    ref: findColIdx(headers, HEADERS_REF),
    cargo: findColIdx(headers, HEADERS_CARGO),
    abono: findColIdx(headers, HEADERS_ABONO),
    saldo: findColIdx(headers, HEADERS_SALDO),
  };

  if (idx.fecha >= 0 && detectarFormatoMmDd(rows, idx.fecha, headerIdx + 1)) {
    throw new Error(
      "El archivo parece usar formato MM/DD/AAAA (mes primero). El importador espera DD/MM/AAAA; convierte las fechas antes de importar para evitar movimientos con fecha cambiada.",
    );
  }
  const movimientos: MovimientoParseado[] = [];
  const ilegibles: FilaDescartada[] = [];
  let sinImporte = 0;
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const fila = rows[r];
    if (csv && fila.length !== headers.length && fila.some((valor) => String(valor ?? "").trim() !== "")) {
      ilegibles.push({ fila: r + 1, motivo: "se esperaban " + headers.length + " campos y se encontraron " + fila.length, valor: "" });
      continue;
    }
    const res = await clasificarFila(fila, idx, r + 1);
    if (res.tipo === "ok") movimientos.push(res.movimiento);
    else if (res.tipo === "ilegible") ilegibles.push(res.descarte);
    else if (res.tipo === "sin_importe") sinImporte++;
  }
  if (ilegibles.length > 0) {
    logger.warn("bbva", "filas ilegibles en el archivo", { total: ilegibles.length });
  }
  return { movimientos: await desambiguarColisiones(movimientos), ilegibles, sinImporte };
}

export async function parseEstadoCuentaBBVA(file: File): Promise<ResultadoParseoBbva> {
  const isCsv = file.name.toLowerCase().endsWith(".csv") || file.type.includes("csv");
  if (isCsv) {
    // N34 (Ola 4): tolera Windows-1252 (estados de cuenta Net Cash en es-MX).
    const text = (await leerArchivoTexto(file)).replace(/^\uFEFF/, "");
    const { data, errors } = Papa.parse<string[]>(text);
    // La detección puede recurrir a coma cuando el archivo trae un preámbulo.
    // En ese caso siguen siendo obligatorias una cabecera y filas del mismo ancho.
    const erroresEstructura = errors.filter((error) => error.type !== "Delimiter");
    if (erroresEstructura.length) {
      return {
        movimientos: [],
        ilegibles: erroresEstructura.map((error) => ({
          fila: (error.row ?? 0) + 1,
          motivo: "sintaxis CSV inválida (" + error.message + ")",
          valor: "",
        })),
        sinImporte: 0,
      };
    }
    return filasAMovimientos(data, true);
  }
  const buf = await file.arrayBuffer();
  // Las fechas, importes y celdas vacías conservan el tipo leído de Excel.
  const rows = await readWorkbook(buf, { layout: "rows" });
  return filasAMovimientos(rows);
}
