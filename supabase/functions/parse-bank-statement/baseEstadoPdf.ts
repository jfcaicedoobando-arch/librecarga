import type { EvidenciaTextoPdf } from "./cotejoTextoPdf.ts";
import type { Fila, Pagina } from "./textoPosicionadoPdf.ts";

type Movimiento = EvidenciaTextoPdf["movimientos"][number] & { concepto: string };

const meses = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const fechaDia = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const fechaPeriodo = /^(\d{1,2})\/([A-Z]{3})\/(\d{4})$/;
const importe = /^-?(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})\.\d{2}$/;
const normalizar = (s: string) => s.replace(/\s+/g, " ").trim();
const rotulo = (s: string) => normalizar(s).normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
const cerca = (n: number, esperado: number) => Math.abs(n - esperado) <= 2.5;

function fecha(d: string, m: string, a: string) {
  const iso = a + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0");
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso ? iso : null;
}

function periodo(s: string) {
  const partes = /^DEL (\S+) AL (\S+)$/.exec(rotulo(s));
  if (!partes) return null;
  function convertir(corta: string) {
    const m = fechaPeriodo.exec(corta);
    if (!m || !meses.includes(m[2])) return null;
    return fecha(m[1], String(meses.indexOf(m[2]) + 1), m[3]);
  }
  const desde = convertir(partes[1]), hasta = convertir(partes[2]);
  return desde && hasta && hasta >= desde && Date.parse(hasta) - Date.parse(desde) <= 92 * 86_400_000
    ? { desde, hasta } : null;
}

function exacta(filas: Fila[], nombre: string, x: number) {
  const matches = filas.filter(f => f.textos.some(t => cerca(t.x, x) && rotulo(t.texto) === nombre));
  return matches.length === 1 ? matches[0] : undefined;
}

function monto(fila: Fila | undefined, fin: number) {
  const matches = fila?.textos.filter(t => cerca(t.fin, fin) && importe.test(t.texto)) ?? [];
  return matches.length === 1 ? Number(matches[0].texto.replace(/[,.]/g, "")) : null;
}

function resumenBase({ filas }: Pagina) {
  const identidad = (etiqueta: string, x: number, fin: number) =>
    exacta(filas, etiqueta, x)?.textos.find(t => cerca(t.fin, fin) && t.x > 415)?.texto;
  const cuenta = identidad("NUMERO DE CUENTA", 318, 546);
  const divisa = rotulo(identidad("DIVISA", 318, 546) ?? "");
  const moneda = divisa === "MONEDA NACIONAL" ? "MXN" : divisa === "DOLAR AMERICANO" ? "USD" : null;
  const limites = periodo(identidad("PERIODO", 321, 542.3) ?? "");
  if (!cuenta || !/^\d{10,18}$/.test(cuenta) || !moneda || !limites) return null;

  const resumen = (etiqueta: string) => monto(exacta(filas, etiqueta, 41.4), 288.2);
  const apertura = resumen("SALDO INICIAL"), cierre = resumen("SALDO AL CORTE");
  const depositos = resumen("DEPOSITOS/ABONOS ( + )"), retiros = resumen("RETIROS/CARGOS ( - )");
  const intereses = resumen("INTERESES PAGADOS ( + )"), comisiones = resumen("COMISIONES COBRADAS ( - )");
  const descuentos = resumen("DESCUENTOS (+)"), iva = resumen("IVA SOBRE COMISIONES ( - )");
  const titulo = exacta(filas, "COMISIONES EFECTIVAMENTE", 318.8);
  const fila = titulo && filas[filas.indexOf(titulo) + 1];
  const efectivas = fila && cerca(titulo.y - fila.y, 10.3) &&
      fila.textos.some(t => cerca(t.x, 318.8) && rotulo(t.texto) === "COBRADAS (-)")
    ? monto(fila, 546) : null;
  if (apertura === null || cierre === null || depositos === null || retiros === null || intereses === null ||
      comisiones === null || descuentos === null || iva === null || efectivas === null ||
      [depositos, retiros, intereses, comisiones, descuentos, iva, efectivas].some(n => n < 0) ||
      comisiones - descuentos !== efectivas) return null;
  const abonos = depositos + intereses, cargos = retiros + efectivas + iva;
  if (apertura + abonos - cargos !== cierre) return null;
  return { ...limites, cuenta, moneda, apertura, cierre, abonos, cargos };
}

function encabezado(fila: Fila) {
  const rotulos = [["FECHA", 39], ["CONCEPTO/REFERENCIA", 108.4], ["CARGOS", 378.5], ["ABONOS", 447.2], ["SALDO", 531.7]] as const;
  return rotulos.every(([titulo, x]) => fila.textos.some(t => cerca(t.x, x) && rotulo(t.texto) === titulo));
}

function fechaOperacion(fila: Fila) {
  return fila.textos.find(t => cerca(t.x, 41.1) && cerca(t.fin, 78))?.texto;
}

function cierreDetalle(pagina: Pagina) {
  return exacta(pagina.filas, "SALDO FINAL", 350.9);
}

function lectorConceptos(filas: Fila[]) {
  const celdas = filas.flatMap(f => {
    const texto = normalizar(f.textos.filter(t => t.x >= 106 && t.fin <= 349).map(t => t.texto).join(" "));
    return texto ? [{ y: f.y, texto }] : [];
  });
  let cursor = 0;
  return (y: number) => {
    // El banco centra fecha e importes respecto a la celda de texto. La primera
    // línea pendiente y la última deben confirmar el mismo centro vertical.
    const incompleto = { concepto: "", referencia: "" };
    const inicio = celdas[cursor];
    if (!inicio) return incompleto;
    const centro = (celda: { y: number }) => cerca((inicio.y + celda.y) / 2, y);
    const final = celdas.findIndex((c, i) => i >= cursor && centro(c));
    const siguiente = celdas[final + 1];
    if (final < 0 || (siguiente && centro(siguiente))) return incompleto;
    const seleccion = celdas.slice(cursor, final + 1);
    cursor = final + 1;
    const bloque = rotulo(seleccion.map(c => c.texto).join(" "));
    const rastreo = /\bCLAVE RASTREO\s*:\s*([A-Z0-9][A-Z0-9._/-]{0,79})(?=\s|$)/.exec(bloque)?.[1];
    const ref = /\b(?:REF\.?|REFERENCIA)\s*:\s*([A-Z0-9][A-Z0-9._/-]{0,79})(?=\s|$)/.exec(bloque)?.[1];
    return { concepto: seleccion[0].texto, referencia: rastreo ?? ref ?? "" };
  };
}

function actividad(paginas: Pagina[], resumen: NonNullable<ReturnType<typeof resumenBase>>) {
  // El primer folio de detalle tiene el encabezado completo. Una página final
  // adicional puede contener sólo el pie. No buscar líneas en anexos fiscales.
  const tablas = paginas.flatMap(p => p.filas.some(encabezado) ? [p] : []);
  const cierres = paginas.flatMap(p => cierreDetalle(p) ? [p] : []);
  if (tablas[0]?.numero !== 2 || tablas.some((p, i) => p.numero !== i + 2) || cierres.length !== 1) return null;
  const ultimo = cierres[0];
  const ultimaTabla = tablas[tablas.length - 1];
  if (ultimo.numero !== ultimaTabla.numero && ultimo.numero !== ultimaTabla.numero + 1) return null;
  if (paginas.some(p => p.numero > ultimaTabla.numero && p.filas.some(f => fechaDia.test(fechaOperacion(f) ?? "")))) return null;

  let saldo = resumen.apertura;
  let apertura = false, abonos = 0, cargos = 0;
  const movimientos: Movimiento[] = [];
  for (const pagina of tablas) {
    const inicio = pagina.filas.findIndex(encabezado);
    const fin = cierreDetalle(pagina);
    const filas = pagina.filas.slice(inicio + 1, fin ? pagina.filas.indexOf(fin) : undefined);
    const concepto = lectorConceptos(filas);
    for (const fila of filas) {
      const valor = fechaOperacion(fila);
      const saldoImpreso = monto(fila, 559.5);
      const cargo = monto(fila, 414), abono = monto(fila, 482.3);
      if (!valor && saldoImpreso === null && cargo === null && abono === null) continue;
      const f = fechaDia.exec(valor ?? "");
      const dia = f ? fecha(f[1], f[2], f[3]) : null;
      if (!dia || saldoImpreso === null || dia < resumen.desde || dia > resumen.hasta) return null;
      const texto = concepto(fila.y);
      if (fila.textos.some(t => cerca(t.x, 108.4) && rotulo(t.texto) === "SALDO INICIAL")) {
        if (apertura || cargo !== null || abono !== null || saldoImpreso !== saldo || pagina.numero !== 2) return null;
        apertura = true;
        continue;
      }
      if (!apertura || (cargo === null) === (abono === null) || (cargo ?? abono ?? 0) <= 0) return null;
      const centavos = (abono ?? 0) - (cargo ?? 0);
      saldo += centavos;
      if (saldo !== saldoImpreso) return null;
      abonos += abono ?? 0;
      cargos += cargo ?? 0;
      movimientos.push({ pagina: pagina.numero, fecha: dia, centavos, ...texto });
    }
  }
  return apertura && saldo === resumen.cierre && abonos === resumen.abonos && cargos === resumen.cargos
    ? { movimientos, paginaFinal: ultimo.numero } : null;
}

export function evidenciaBase(paginas: Pagina[], compararConcepto?: (texto: string, indice: number) => void): EvidenciaTextoPdf | null {
  const primera = paginas[0];
  if (!primera?.filas.some(f => f.textos.some(t => /^BANCO BASE, S\.A\./.test(rotulo(t.texto))))) return null;
  const incompleta: EvidenciaTextoPdf = { formato: "base", paginas: paginas.length, ambiguos: 1,
    campos: [], movimientos: [], sinTexto: [], sinMovimientos: [] };
  const resumen = resumenBase(primera);
  if (!resumen) return incompleta;
  const lectura = actividad(paginas, resumen);
  if (!lectura) return incompleta;
  const campos: Omit<EvidenciaTextoPdf["campos"][number], "pagina">[] = [
    { campo: "bank", valor: "BASE" }, { campo: "accountLast4", valor: resumen.cuenta.slice(-4) },
    { campo: "currency", valor: resumen.moneda }, { campo: "from", valor: resumen.desde },
    { campo: "to", valor: resumen.hasta }, { campo: "opening", valor: resumen.apertura }, { campo: "closing", valor: resumen.cierre },
    { campo: "credits", valor: resumen.abonos }, { campo: "debits", valor: resumen.cargos },
  ];
  lectura.movimientos.forEach((r, i) => compararConcepto?.(r.concepto, i));
  return { formato: "base", paginas: paginas.length, ambiguos: 0,
    sinTexto: paginas.filter(p => !p.filas.length).map(p => p.numero),
    sinMovimientos: lectura.movimientos.length ? [] : [lectura.paginaFinal],
    movimientos: lectura.movimientos.map(({ concepto: _concepto, ...r }) => r),
    campos: campos.map(c => ({ ...c, pagina: 1 })) };
}
