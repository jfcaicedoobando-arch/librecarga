type LecturaPdf = {
  opening: number | null; closing: number | null; credits: number | null; debits: number | null;
  bank: string | null; currency: string | null; accountLast4: string | null;
  from: string | null; to: string | null; pages: number | null;
  lines: { page: number; date: string; settlementDate?: string; reference: string; amount: number }[];
};

const nombres = {
  opening: "Saldo inicial", closing: "Saldo final", credits: "Abonos", debits: "Cargos",
  from: "Inicio", to: "Fin", currency: "Moneda", accountLast4: "Terminación de cuenta", bank: "Banco",
} as const;
type Campo = keyof typeof nombres;
type Dato = { campo: Campo; valor: string | number; pagina: number };
type Movimiento = { pagina: number; fecha: string; fechaLiquidacion?: string; referencia: string; centavos: number };
type GrupoMovimiento = { fila: Movimiento; impresas: number; capturadas: number };
// La clave del banco receptor se imprime después de algunas referencias SPEI de BBVA.
export const referenciaBbva = (s: string) => s.trim().replace(/^(\d{10})\s+\d{3}$/, "$1");
export type EvidenciaTextoPdf = {
  formato?: "bbva" | "base";
  campos: Dato[];
  movimientos: Movimiento[];
  paginas: number;
  sinTexto: number[];
  ambiguos: number;
  sinMovimientos: number[];
};

const etiquetas: Record<string, Campo> = {
  INICIAL: "opening", "SALDO INICIAL": "opening", FINAL: "closing", "SALDO FINAL": "closing",
  ABONOS: "credits", "TOTAL DE ABONOS": "credits", CARGOS: "debits", "TOTAL DE CARGOS": "debits",
};

// No interpretar fechas cortas, signos inferidos del concepto ni separadores decimales ambiguos.
function dinero(s: string): number | null {
  if (!/^[+-]?(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})\.\d{2}$/.test(s)) return null;
  return Number(s.replace(/[,.]/g, ""));
}
function fecha(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
}
function cabecera(linea: string, anotar: (campo: Campo, valor: string | number) => void) {
  if (linea === "BBVA" || linea === "BANCO BASE") anotar("bank", linea === "BBVA" ? "BBVA" : "BASE");
  const cuenta = /^(?:NUMERO DE )?CUENTA[: ]+[*X]*(\d{4,18})$/.exec(linea);
  if (cuenta) anotar("accountLast4", cuenta[1].slice(-4));
  const moneda = /^MONEDA[: ]+(MXN|USD)$/.exec(linea);
  if (moneda) anotar("currency", moneda[1]);
  const limite = /^(DESDE|HASTA)[: ]+(\S+)$/.exec(linea);
  if (limite && fecha(limite[2])) anotar(limite[1] === "DESDE" ? "from" : "to", limite[2]);
  const saldos = /^INICIO (\S+) FIN (\S+)$/.exec(linea);
  if (saldos) {
    const inicio = dinero(saldos[1]), fin = dinero(saldos[2]);
    if (inicio !== null && fin !== null) { anotar("opening", inicio); anotar("closing", fin); }
  }
  const monto = /^([A-Z ]{3,30}?)[: ]+\$? ?([+\d.,-]+)$/.exec(linea);
  if (!monto || !Object.hasOwn(etiquetas, monto[1])) return;
  const valor = dinero(monto[2]);
  if (valor !== null) anotar(etiquetas[monto[1]], valor);
}

function movimiento(linea: string, pagina: number, firmado: boolean): (Movimiento & { concepto: string }) | null {
  // La columna Cantidad tiene signo. Para Cargo/Abono la dirección debe estar impresa.
  const columna = firmado && /^([A-Z0-9_.-]{1,70}) (\S+) (\S+) (.+)$/.exec(linea);
  if (columna && fecha(columna[2])) {
    const n = dinero(columna[3]);
    if (n) return { pagina, fecha: columna[2], referencia: columna[1], centavos: n, concepto: columna[4] };
  }
  const m = /^(\S+) ([A-Z0-9_.-]{1,70}) (ABONO|CARGO) \$? ?([\d.,]+)(?: (.+))?$/.exec(linea);
  if (!m || !fecha(m[1])) return null;
  const n = dinero(m[4]);
  return n ? { pagina, fecha: m[1], referencia: m[2], centavos: m[3] === "CARGO" ? -n : n, concepto: m[5] ?? "" } : null;
}

// No devolver texto libre, descripciones ni números de cuenta al hilo de la vista.
export function evidenciaTextoPdf(paginas: string[][], compararConcepto?: (texto: string, indice: number) => void): EvidenciaTextoPdf {
  const campos: Dato[] = [], movimientos: Movimiento[] = [], sinTexto: number[] = [], sinMovimientos: number[] = [];
  let ambiguos = 0;
  paginas.forEach((filas, i) => {
    const pagina = i + 1;
    if (!filas.length) sinTexto.push(pagina);
    let firmado = false;
    for (const texto of filas) {
      if (texto.length > 1200) continue;
      const linea = texto.trim().toUpperCase().replace(/\s+/g, " ");
      if (linea === "REFERENCIA FECHA CANTIDAD CONCEPTO") firmado = true;
      if (linea === "SIN MOVIMIENTOS") sinMovimientos.push(pagina);
      cabecera(linea, (campo, valor) => campos.push({ campo, valor, pagina }));
      const leida = movimiento(linea, pagina, firmado);
      if (leida) {
        const { concepto, ...fila } = leida;
        compararConcepto?.(concepto, movimientos.length);
        movimientos.push(fila);
      }
    }
  });
  const unicos: Dato[] = [];
  for (const campo of Object.keys(nombres)) {
    const candidatos = campos.filter((a) => a.campo === campo);
    if (!candidatos.length) continue;
    if (candidatos.some((a) => a.valor !== candidatos[0].valor)) ambiguos++;
    else unicos.push(candidatos[0]);
  }
  return { campos: unicos, movimientos, paginas: paginas.length, sinTexto, sinMovimientos, ambiguos };
}

const mostrar = (n: number) => (n / 100).toFixed(2);

function compararCabecera(pdf: EvidenciaTextoPdf, lectura: LecturaPdf, diferencias: string[]) {
  let comparados = 0;
  if (lectura.pages && lectura.pages !== pdf.paginas) diferencias.push("El original tiene " + pdf.paginas + " páginas.");
  for (const { campo, valor, pagina } of pdf.campos) {
    const capturado = lectura[campo];
    if (capturado === null) continue;
    // En BASE los totales se reconstruyen desde el desglose. Un rótulo aislado no lo representa.
    if ((campo === "credits" || campo === "debits") && lectura.bank !== "BBVA" && pdf.formato !== "base") continue;
    comparados++;
    const dato = typeof capturado === "number" ? Math.round(capturado * 100) : capturado;
    if (dato !== valor) {
      diferencias.push("Pág. " + pagina + " · " + nombres[campo] + " · PDF " +
        (typeof valor === "number" ? mostrar(valor) : valor) + " · lectura " +
        (typeof dato === "number" ? mostrar(dato) : dato));
    }
  }
  if (pdf.sinMovimientos.length && !pdf.movimientos.length && lectura.lines.length) {
    diferencias.push("Pág. " + pdf.sinMovimientos[0] + " · El texto indica «Sin movimientos» y hay filas en la lectura.");
  }
  return comparados;
}

const claveMovimiento = (pagina: number, fecha: string, referencia: string, centavos: number) =>
  JSON.stringify([pagina, fecha, referencia, centavos]);
const claveCapturada = (linea: LecturaPdf["lines"][number]) =>
  claveMovimiento(linea.page, linea.date, linea.reference.trim().toUpperCase(), Math.round(linea.amount * 100));

function compararLiquidacionesUnicas(lectura: LecturaPdf, grupos: Map<string, GrupoMovimiento>, diferencias: string[]) {
  // Con filas faltantes, comparar LIQ sólo cuando la identidad restante determina una pareja.
  for (const [indice, linea] of lectura.lines.entries()) {
    const grupo = grupos.get(claveCapturada(linea));
    if (grupo?.impresas === 1 && grupo.capturadas === 1 && grupo.fila.fechaLiquidacion !== linea.settlementDate) {
      diferencias.push("Pág. " + grupo.fila.pagina + " · Fecha de liquidación distinta en el renglón capturado " + (indice + 1) + ".");
    }
  }
}

export function compararTextoPdf(pdf: EvidenciaTextoPdf, lectura: LecturaPdf) {
  const diferencias: string[] = [];
  const comparados = compararCabecera(pdf, lectura, diferencias);
  const cotejaLiquidacion = pdf.formato === "bbva" || pdf.formato === "base";
  let coincidencias = 0;
  // Una ocurrencia en el PDF respalda como máximo una fila. El orden se comprueba por separado.
  const grupos = new Map<string, GrupoMovimiento>();
  for (const fila of pdf.movimientos) {
    const k = claveMovimiento(fila.pagina, fila.fecha, fila.referencia, fila.centavos);
    const g = grupos.get(k);
    if (g) g.impresas++;
    else grupos.set(k, { fila, impresas: 1, capturadas: 0 });
  }
  for (const l of lectura.lines) {
    const g = grupos.get(claveCapturada(l));
    if (g) g.capturadas++;
  }
  for (const { fila, impresas, capturadas } of grupos.values()) {
    coincidencias += Math.min(impresas, capturadas);
    if (impresas !== capturadas) {
      diferencias.push("Pág. " + fila.pagina + " · " + fila.fecha + " · Ref. …" + fila.referencia.slice(-6) +
        " · " + mostrar(fila.centavos) + " · PDF ×" + impresas + " · lectura ×" + capturadas);
    }
  }
  if (coincidencias === pdf.movimientos.length && coincidencias === lectura.lines.length) {
    const desorden = pdf.movimientos.findIndex((fila, indice) =>
      claveCapturada(lectura.lines[indice]) !== claveMovimiento(fila.pagina, fila.fecha, fila.referencia, fila.centavos));
    if (desorden >= 0) diferencias.push("El orden de los movimientos difiere a partir de la fila " + (desorden + 1) + ".");
    else if (cotejaLiquidacion) {
      pdf.movimientos.forEach((fila, i) => {
        if (fila.fechaLiquidacion !== lectura.lines[i].settlementDate)
          diferencias.push("Pág. " + fila.pagina + " · Fecha de liquidación distinta en la fila " + (i + 1) + ".");
      });
    }
  } else if (cotejaLiquidacion) {
    compararLiquidacionesUnicas(lectura, grupos, diferencias);
  }
  return { diferencias, comparados, coincidencias, pendientes: lectura.lines.length - coincidencias };
}
