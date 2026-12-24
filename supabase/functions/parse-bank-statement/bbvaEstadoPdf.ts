import { getDocument, type PDFDocumentProxy } from "unpdf/pdfjs";
import { referenciaBbva, type EvidenciaTextoPdf } from "./cotejoTextoPdf.ts";

type Texto = { x: number; fin: number; y: number; texto: string };
type Fila = { y: number; textos: Texto[] };
type Pagina = { numero: number; filas: Fila[] };
type Posicion = { pagina: Pagina; indice: number };
type Movimiento = EvidenciaTextoPdf["movimientos"][number] & { concepto: string };

const meses = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const fechaCorta = /^(\d{2}\/(?:ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC))\b/i;
const dinero = /^(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})\.\d{2}$/;
const normalizar = (s: string) => s.replace(/\s+/g, " ").trim();
const rotulo = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
const juntar = (textos: Texto[]) => normalizar(textos.map(t => t.texto).join(" "));
const cerca = (valor: number, esperado: number) => Math.abs(valor - esperado) <= 3;
// Las posiciones se miden en puntos del formulario BBVA de tamaño carta.
const carta = [0, 0, 612, 792];

function monto(fila: Fila, fin: number) {
  const celdas = fila.textos.filter(t => cerca(t.fin, fin) && dinero.test(t.texto));
  return celdas.length === 1 ? Number(celdas[0].texto.replace(/[,.]/g, "")) : null;
}

function unico<T>(valores: T[]) {
  return valores.length && valores.every(v => v === valores[0]) ? valores[0] : undefined;
}

function iso(s: string) {
  const [dia, mes, anio] = s.split("/");
  const fecha = `${anio}-${mes}-${dia}`;
  const ms = Date.parse(fecha);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === fecha ? ms : null;
}

function cabecera(filas: Fila[]) {
  const derecha = filas.map(f => ({ ...f, textos: f.textos.filter(t => t.x >= 305) }));
  const leyenda = derecha.map(f => rotulo(juntar(f.textos)));
  const periodo = unico(leyenda.flatMap(s => s.match(/^PERIODO DEL (\d{2}\/\d{2}\/\d{4}) AL (\d{2}\/\d{2}\/\d{4})$/)?.[0] ?? []));
  const cuenta = unico(leyenda.flatMap(s => s.match(/^NO\. DE CUENTA (\d{10})$/)?.[1] ?? []));
  const moneda = unico(leyenda.flatMap(s => s === "MONEDA NACIONAL" ? ["MXN"] : s === "MONEDA DOLARES" ? ["USD"] : []));
  const limites = periodo?.match(/(\d{2}\/\d{2}\/\d{4})/g);
  if (!limites || !cuenta || !moneda) return null;
  const desde = iso(limites[0]), hasta = iso(limites[1]);
  if (desde === null || hasta === null || hasta < desde || hasta - desde > 92 * 86_400_000) return null;
  const resumen = (nombre: RegExp) => derecha.filter((_, i) => nombre.test(leyenda[i]));
  const cifras = (nombre: RegExp) => {
    const candidatas = resumen(nombre);
    const valor = unico(candidatas.map(f => monto(f, 600)));
    const conteo = unico(candidatas.map(f => {
      const celdas = f.textos.filter(t => t.x >= 450 && t.fin <= 467 && /^\d{1,4}$/.test(t.texto));
      return celdas.length === 1 ? Number(celdas[0].texto) : undefined;
    }));
    return { valor, conteo };
  };
  const apertura = cifras(/^SALDO DE OPERACION INICIAL\b/).valor;
  const cierre = cifras(/^SALDO FINAL \(\+\)/).valor;
  const abonos = cifras(/^DEPOSITOS \/ ABONOS \(\+\)/);
  const cargos = cifras(/^RETIROS \/ CARGOS \(-\)/);
  if (apertura == null || cierre == null || abonos.valor == null || cargos.valor == null ||
      abonos.conteo === undefined || cargos.conteo === undefined || apertura + abonos.valor - cargos.valor !== cierre) return null;
  return { desde, hasta, cuenta, moneda, apertura, cierre, abonos: abonos.valor, cargos: cargos.valor,
    cantidadAbonos: abonos.conteo, cantidadCargos: cargos.conteo };
}

function encabezado(fila: Fila) {
  const titulos = ["OPER", "LIQ", "COD. DESCRIPCION", "REFERENCIA", "CARGOS", "ABONOS", "OPERACION", "LIQUIDACION"];
  return rotulo(juntar(fila.textos)) === titulos.join(" ") &&
    fila.textos.some(t => cerca(t.x, 377) && t.texto === "CARGOS") &&
    fila.textos.some(t => cerca(t.x, 434) && t.texto === "ABONOS");
}

function pie(filas: Fila[], indice: number) {
  function total(fila: Fila | undefined, tipo: string) {
    if (!fila || !fila.textos.some(t => cerca(t.x, 27) && rotulo(t.texto) === "TOTAL IMPORTE " + tipo) ||
        !fila.textos.some(t => cerca(t.x, 313) && rotulo(t.texto) === "TOTAL MOVIMIENTOS " + tipo)) return null;
    const recuento = fila.textos.filter(t => cerca(t.fin, 593) && /^\d{1,4}$/.test(t.texto));
    return { valor: monto(fila, 272), conteo: recuento.length === 1 ? Number(recuento[0].texto) : null };
  }
  return { cargos: total(filas[indice + 1], "CARGOS"), abonos: total(filas[indice + 2], "ABONOS") };
}

function fechasPeriodo(desde: number, hasta: number) {
  const fechas = new Map<string, string>();
  for (let ms = desde; ms <= hasta; ms += 86_400_000) {
    const fecha = new Date(ms);
    fechas.set(String(fecha.getUTCDate()).padStart(2, "0") + "/" + meses[fecha.getUTCMonth()], fecha.toISOString().slice(0, 10));
  }
  return fechas;
}

function fechaOperacion(fila: Fila) {
  return fila.textos.find(t => cerca(t.x, 10))?.texto.match(fechaCorta)?.[1]?.toUpperCase().replace(/SET$/, "SEP");
}

function movimiento(fila: Fila, pagina: number, fecha: string | undefined, fechas: Map<string, string>): Movimiento | null {
  const cargo = monto(fila, 408), abono = monto(fila, 469);
  const detalle = juntar(fila.textos.filter(t => t.x >= 49 && t.fin < 367));
  const liquidacion = detalle.match(fechaCorta)?.[1];
  const concepto = liquidacion ? detalle.slice(liquidacion.length).replace(/\bref\.(?:\s+.+)?$/i, "").trim() : "";
  if (!fecha || !liquidacion || !concepto || concepto.length > 1000 || !(cargo || abono) ||
      (cargo !== null && abono !== null)) return null;
  const fechaLiquidacion = fechas.get(liquidacion.toUpperCase().replace(/SET$/, "SEP"));
  return { pagina, fecha, fechaLiquidacion, centavos: (abono ?? 0) - (cargo ?? 0), referencia: "", concepto };
}

function fragmentoReferencia(fila: Fila, pendiente: boolean) {
  if (pendiente) {
    const [celda] = fila.textos;
    return fila.textos.length === 1 && cerca(celda.x, 86) && celda.fin < 367 ? celda.texto : null;
  }
  const ref = juntar(fila.textos.filter(t => t.x >= 80 && t.fin < 367)).match(/\bref\.(?:\s+(.*))?$/i);
  return ref ? ref[1] ?? "" : undefined;
}

function guardarReferencia(anterior: Movimiento | undefined, pagina: number, fragmento: string) {
  if (!anterior || anterior.referencia || anterior.pagina < pagina - 1) return false;
  const referencia = referenciaBbva(normalizar(fragmento).toUpperCase());
  if (referencia && !/^[A-Z0-9][A-Z0-9 ._:/-]{0,249}$/.test(referencia)) return false;
  anterior.referencia = referencia;
  return true;
}

function movimientos(regiones: Posicion[], fin: Posicion, fechas: Map<string, string>, liquidaciones: Map<string, string>) {
  const lista: Movimiento[] = [];
  let referenciaPendiente = false;
  for (const { pagina, indice } of regiones) {
    const hasta = pagina.numero === fin.pagina.numero ? fin.indice : undefined;
    for (const fila of pagina.filas.slice(indice + 1, hasta)) {
      const fecha = fechaOperacion(fila);
      const fragmento = fragmentoReferencia(fila, referenciaPendiente);
      if (fragmento === null) return null;
      if (fecha) {
        const nueva = movimiento(fila, pagina.numero, fechas.get(fecha), liquidaciones);
        if (!nueva || (lista.length && !lista.at(-1)?.referencia) || lista.length >= 5000) return null;
        lista.push(nueva);
      }
      if (fragmento !== undefined) {
        if (!guardarReferencia(lista.at(-1), pagina.numero, fragmento)) return null;
        referenciaPendiente = fragmento === "";
      }
    }
  }
  return lista.every(r => r.referencia) ? lista : null;
}

function agrupar(textos: Texto[]) {
  const filas: Fila[] = [];
  for (const celda of textos.sort((a, b) => b.y - a.y)) {
    const ultima = filas.at(-1);
    if (ultima && Math.abs(ultima.y - celda.y) <= 2.2) ultima.textos.push(celda);
    else filas.push({ y: celda.y, textos: [celda] });
  }
  for (const fila of filas) fila.textos.sort((a, b) => a.x - b.x);
  return filas;
}

async function leerPaginas(pdf: PDFDocumentProxy) {
  if (!pdf.numPages || pdf.numPages > 500) return null;
  const paginas: Pagina[] = [];
  let elementos = 0;
  for (let numero = 1; numero <= pdf.numPages; numero++) {
    const pagina = await pdf.getPage(numero);
    if (pagina.rotate !== 0 || pagina.view.some((v, i) => Math.abs(v - carta[i]) > 0.5)) return null;
    const contenido = await pagina.getTextContent();
    elementos += contenido.items.length;
    if (elementos > 50000) return null;
    const textos = contenido.items.flatMap(t => "str" in t && t.str.trim()
      ? [{ x: t.transform[4], y: t.transform[5], fin: t.transform[4] + t.width, texto: t.str.trim() }] : []);
    paginas.push({ numero, filas: agrupar(textos) });
    pagina.cleanup();
  }
  return paginas;
}

function totalesDetalle(paginas: Pagina[], final: Posicion) {
  const actual = pie(final.pagina.filas, final.indice);
  const siguiente = paginas[final.pagina.numero];
  if (actual.abonos || actual.cargos || !siguiente || final.pagina.filas[final.indice].y >= 80) return actual;
  // Si el rótulo quedó al pie del folio, las dos líneas del total pasan juntas al siguiente.
  const inicio = siguiente.filas.findIndex(f => f.y > 620 &&
    f.textos.some(t => cerca(t.x, 27) && rotulo(t.texto) === "TOTAL IMPORTE CARGOS"));
  return inicio >= 0 ? pie(siguiente.filas, inicio - 1) : actual;
}

function leerActividad(paginas: Pagina[], tablas: Posicion[], final: Posicion, resumen: NonNullable<ReturnType<typeof cabecera>>) {
  const ultima = tablas.at(-1);
  if (!ultima && final.pagina.filas.slice(0, final.indice).some(fechaOperacion)) return null;
  const cierre = totalesDetalle(paginas, final);
  if (cierre.abonos?.valor !== resumen.abonos || cierre.abonos.conteo !== resumen.cantidadAbonos ||
      cierre.cargos?.valor !== resumen.cargos || cierre.cargos.conteo !== resumen.cantidadCargos) return null;
  const regiones = ultima && final.pagina.numero > ultima.pagina.numero
    ? [...tablas, { pagina: final.pagina, indice: -1 }] : tablas;
  // LIQ puede cruzar el cambio de mes o año. Resolver únicamente el día y mes impresos.
  const margen = 31 * 86_400_000;
  const lista = movimientos(regiones, final, fechasPeriodo(resumen.desde, resumen.hasta),
    fechasPeriodo(resumen.desde - margen, resumen.hasta + margen));
  if (!lista) return null;
  const abonos = lista.filter(r => r.centavos > 0), cargos = lista.filter(r => r.centavos < 0);
  return abonos.length === resumen.cantidadAbonos && cargos.length === resumen.cantidadCargos &&
    abonos.reduce((s, r) => s + r.centavos, 0) === resumen.abonos &&
    cargos.reduce((s, r) => s - r.centavos, 0) === resumen.cargos ? lista : null;
}

function ordenDetalle(tablas: Posicion[], pies: Posicion[]) {
  if (pies.length !== 1 || tablas.some(({ pagina }, i) => pagina.numero !== tablas[0].pagina.numero + i)) return false;
  const ultima = tablas.at(-1);
  if (!ultima) return true;
  const final = pies[0];
  const distancia = final.pagina.numero - ultima.pagina.numero;
  return distancia === 1 || (distancia === 0 && final.indice > ultima.indice);
}

function evidenciaBbva(paginas: Pagina[], compararConcepto?: (texto: string, indice: number) => void): EvidenciaTextoPdf | null {
  const posiciones = (esFila: (fila: Fila) => boolean) =>
    paginas.flatMap(pagina => pagina.filas.flatMap((fila, indice) => esFila(fila) ? [{ pagina, indice }] : []));
  const tablas = posiciones(encabezado);
  const pies = posiciones(f => f.textos.some(t => cerca(t.x, 10) && rotulo(t.texto) === "TOTAL DE MOVIMIENTOS"));
  if (!tablas.length && !pies.length) return null;
  const incompleta: EvidenciaTextoPdf = { formato: "bbva", paginas: paginas.length, ambiguos: 1,
    campos: [], movimientos: [], sinTexto: [], sinMovimientos: [] };
  if (!ordenDetalle(tablas, pies)) return incompleta;
  const final = pies[0], primera = tablas[0] ?? final;
  const resumen = cabecera(primera.pagina.filas.slice(0, primera.indice));
  if (!resumen) return incompleta;
  const lista = leerActividad(paginas, tablas, final, resumen);
  if (!lista) return incompleta;
  const sinTexto = paginas.filter(p => !p.filas.length).map(p => p.numero);
  // El primer folio puede contener sólo la portada. Excluirlo únicamente con toda la actividad respaldada.
  if (primera.pagina.numero === 2 && sinTexto[0] === 1) sinTexto.shift();
  lista.forEach((r, i) => compararConcepto?.(r.concepto, i));
  const campos: Omit<EvidenciaTextoPdf["campos"][number], "pagina">[] = [
    { campo: "bank", valor: "BBVA" }, { campo: "accountLast4", valor: resumen.cuenta.slice(-4) },
    { campo: "currency", valor: resumen.moneda }, { campo: "from", valor: new Date(resumen.desde).toISOString().slice(0, 10) },
    { campo: "to", valor: new Date(resumen.hasta).toISOString().slice(0, 10) },
    { campo: "opening", valor: resumen.apertura }, { campo: "closing", valor: resumen.cierre },
    { campo: "credits", valor: resumen.abonos }, { campo: "debits", valor: resumen.cargos },
  ];
  return { formato: "bbva", paginas: paginas.length, ambiguos: 0, sinTexto, sinMovimientos: lista.length ? [] : [final.pagina.numero],
    movimientos: lista.map(({ concepto: _concepto, ...r }) => r),
    campos: campos.map(x => ({ ...x, pagina: primera.pagina.numero })) };
}

export async function textoBbva(bytes: ArrayBuffer, compararConcepto?: (texto: string, indice: number) => void) {
  // Sólo se obtiene texto posicionado. No se renderizan imágenes ni se ejecutan acciones del PDF.
  const tarea = getDocument({ data: new Uint8Array(bytes.slice(0)), stopAtErrors: true,
    useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  try {
    const paginas = await leerPaginas(await tarea.promise);
    return paginas ? evidenciaBbva(paginas, compararConcepto) : null;
  } catch {
    return null;
  } finally {
    await tarea.destroy().catch(() => undefined);
  }
}
