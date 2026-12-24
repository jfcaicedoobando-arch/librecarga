import { strict as assert } from "node:assert";
import { PDFDocument, type PDFPage } from "npm:pdf-lib@1.17.1";
import type { AuthContext } from "../_shared/auth.ts";
import type { interpretarRespuesta } from "./extraccion.ts";
import { informeOriginal, sellarLectura } from "./sellarLectura.ts";
import { obtenerTextoEstadoPdf } from "./textoEstadoPdf.ts";

// Documento ficticio. Las coordenadas reproducen la maquetación bancaria, sin copiar datos de clientes.
function fila(pagina: PDFPage, y: number, columnas: [number, string][]) {
  for (const [x, text] of columnas) pagina.drawText(text, { x, y, size: 8 });
}

function importe(pagina: PDFPage, y: number, derecha: number, texto: string) {
  // Helvetica PDF: todos los dígitos tienen 556 unidades y punto/coma tienen 278.
  const ancho = [...texto].reduce((total, caracter) => total + (/[0-9]/.test(caracter) ? 556 : 278), 0);
  fila(pagina, y, [[derecha - ancho * 8 / 1000, texto]]);
}

function encabezado(pagina: PDFPage, y: number) {
  fila(pagina, y + 12, [[33, "FECHA"], [522, "SALDO"]]);
  fila(pagina, y, [[18, "OPER"], [51, "LIQ"], [86, "COD. DESCRIPCIÓN"], [230, "REFERENCIA"],
    [377, "CARGOS"], [434, "ABONOS"], [485, "OPERACIÓN"], [548, "LIQUIDACIÓN"]]);
}

function pie(pagina: PDFPage, y: number, sinActividad: boolean, titulo = true) {
  if (titulo) fila(pagina, y, [[10, "Total de Movimientos"]]);
  fila(pagina, y - 14, [[27, "TOTAL IMPORTE CARGOS"], [313, "TOTAL MOVIMIENTOS CARGOS"]]);
  fila(pagina, y - 26, [[27, "TOTAL IMPORTE ABONOS"], [313, "TOTAL MOVIMIENTOS ABONOS"]]);
  importe(pagina, y - 14, 272, sinActividad ? "0.00" : "50.00");
  importe(pagina, y - 26, 272, sinActividad ? "0.00" : "101.01");
  for (const altura of [y - 14, y - 26]) fila(pagina, altura, [[588, sinActividad ? "0" : "2"]]);
}

type Movimiento = { fecha: string; liquidacion?: string; concepto: string; cargo?: string; abono?: string };

function movimiento(pagina: PDFPage, y: number, datos: Movimiento) {
  fila(pagina, y, [[10, datos.fecha], [52, `${datos.liquidacion ?? datos.fecha}    ${datos.concepto}`]]);
  if (datos.cargo) importe(pagina, y, 408, datos.cargo);
  if (datos.abono) importe(pagina, y, 469, datos.abono);
  importe(pagina, y, 534, "999.99");
  importe(pagina, y, 602, "999.99");
}

function dibujarResumen(resumen: PDFPage, moneda: string, sinActividad: boolean) {
  fila(resumen, 735, [[310, "Periodo"], [481, "DEL"], [499, "01/02/2026"], [543, "AL"], [555, "28/02/2026"]]);
  fila(resumen, 660, [[324, "No. Cuenta CLABE"], [514, "000000000000009876"]]);
  fila(resumen, 569, [[10, "Información Financiera"], [473, "MONEDA"]]);
  fila(resumen, 567, [[526, moneda]]);
  fila(resumen, 529, [[16, "Saldo Promedio"], [250, "3,210.00"], [316, "Saldo de Liquidación Inicial"]]);
  importe(resumen, 529, 600, "1,000.00");
  fila(resumen, 516, [[316, "Saldo de Operación Inicial"]]);
  importe(resumen, 516, 600, "1,000.00");
  const cantidad = sinActividad ? "0" : "2";
  const cierre = sinActividad ? "1,000.00" : "1,051.01";
  fila(resumen, 504, [[316, "Depósitos / Abonos (+)"], [455, cantidad]]);
  importe(resumen, 504, 600, sinActividad ? "0.00" : "101.01");
  fila(resumen, 491, [[316, "Retiros / Cargos (-)"], [455, cantidad]]);
  importe(resumen, 491, 600, sinActividad ? "0.00" : "50.00");
  fila(resumen, 478, [[316, "Saldo Final (+)"]]);
  importe(resumen, 478, 600, cierre);
  fila(resumen, 466, [[316, "Saldo de Operación Final"]]);
  importe(resumen, 466, 600, cierre);
}

function dibujarMovimientos(resumen: PDFPage, detalle: PDFPage, omitirReferencia: boolean, referenciaPartida: boolean) {
  movimiento(resumen, 196, { fecha: "04/FEB", liquidacion: "05/FEB", concepto: "T20 SPEI RECIBIDO", abono: "101.00" });
  // Su referencia está en la siguiente página, antes de cualquier fecha nueva.
  if (!omitirReferencia) {
    fila(detalle, 645, [[86, referenciaPartida ? "Pago ficticio Ref." : "Pago ficticio Ref. 0000000042 014"]]);
    if (referenciaPartida) fila(detalle, 633, [[84, "0000000042 014"]]);
  }
  for (const y of [620, 591]) {
    movimiento(detalle, y, { fecha: "05/FEB", concepto: "X01 CARGO FICTICIO", cargo: "25.00" });
    fila(detalle, y - 12, [[86, "Ref. 0000901"]]);
  }
  movimiento(detalle, 561, { fecha: "08/FEB", concepto: "Y45 COMPENSACION POR RETRASO", abono: "0.01" });
  fila(detalle, 549, [[88, "Ref. COMP SPEI"]]);
}

async function pdfBbva({ omitirReferencia = false, omitirDetalle = false, moneda = "NACIONAL",
  sinActividad = false, referenciaPartida = false, pieEnSiguientePagina = false, piePartido = false } = {}) {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawRectangle({ x: 20, y: 20, width: 100, height: 40 });
  const resumen = doc.addPage([612, 792]);
  const detalle = doc.addPage([612, 792]);
  const anexo = doc.addPage([612, 792]);
  [resumen, detalle, anexo].forEach((pagina, i) => {
    fila(pagina, 780, [[497, "Estado de Cuenta"]]);
    fila(pagina, 768, [[435, "CASH MANAGEMENT M.N. S INT"]]);
    fila(pagina, 757, [[529, `PAGINA ${i + 2} / 4`]]);
    fila(pagina, 705, [[324, "No. de Cuenta"], [555, "0000004321"]]);
  });
  dibujarResumen(resumen, moneda, sinActividad);
  fila(anexo, 600, [[10, "Información y canales de atención"]]);
  if (sinActividad) {
    pie(resumen, 222, true);
    return Uint8Array.from(await doc.save()).buffer;
  }
  fila(resumen, 235, [[10, "Detalle de Movimientos Realizados"]]);
  encabezado(resumen, 210);
  encabezado(detalle, 658);
  if (omitirDetalle) {
    fila(anexo, 530, [[10, "Sin movimientos"]]);
    return Uint8Array.from(await doc.save()).buffer;
  }

  dibujarMovimientos(resumen, detalle, omitirReferencia, referenciaPartida);
  if (piePartido) {
    fila(detalle, 59, [[10, "Total de Movimientos"]]);
    pie(anexo, 674, false, false);
  } else if (pieEnSiguientePagina) pie(anexo, 650, false);
  else pie(detalle, 500, false);
  return Uint8Array.from(await doc.save()).buffer;
}

type Lectura = NonNullable<ReturnType<typeof interpretarRespuesta>>;
const lectura: Lectura = {
  bank: "BBVA", currency: "MXN", accountLast4: "4321", from: "2026-02-01", to: "2026-02-28",
  opening: 1000, closing: 1051.01, credits: 101.01, debits: 50, creditCount: 2, debitCount: 2,
  pages: 4, readPages: [1, 2, 3, 4], status: "review",
  lines: [
    { id: crypto.randomUUID(), page: 2, date: "2026-02-04", settlementDate: "2026-02-05", reference: "0000000042", description: "T20 SPEI RECIBIDO", amount: 101 },
    { id: crypto.randomUUID(), page: 3, date: "2026-02-05", settlementDate: "2026-02-05", reference: "0000901", description: "X01 CARGO FICTICIO", amount: -25 },
    { id: crypto.randomUUID(), page: 3, date: "2026-02-05", settlementDate: "2026-02-05", reference: "0000901", description: "X01 CARGO FICTICIO", amount: -25 },
    { id: crypto.randomUUID(), page: 3, date: "2026-02-08", settlementDate: "2026-02-08", reference: "COMP SPEI", description: "Y45 COMPENSACION POR RETRASO", amount: 0.01 },
  ],
};

Deno.test("BBVA coteja el PDF en columnas, la fecha de operación y la referencia de otra página", async () => {
  const bytes = await pdfBbva();
  const evidencia = await obtenerTextoEstadoPdf(bytes);
  assert.equal(evidencia.paginas, 4);
  assert.deepEqual(evidencia.movimientos, lectura.lines.map((linea) => ({
    pagina: linea.page, fecha: linea.date, fechaLiquidacion: linea.settlementDate,
    referencia: linea.reference, centavos: Math.round(linea.amount * 100),
  })));
  const informe = await informeOriginal(bytes, lectura);
  assert.ok(informe.campos >= 9);
  assert.equal(informe.coinciden, 4);
  assert.equal(informe.impresas, 4);
  assert.equal(informe.pendientes, 0);
  assert.equal(informe.diferencias, 0);
  assert.equal(informe.ambiguos, 0);
  assert.equal(informe.sinTexto, 0);
  assert.equal(informe.sinMovimientos, false);
  assert.doesNotMatch(JSON.stringify(informe), /FICTICIO|0000000042|COMP SPEI/);
});

Deno.test("BBVA lee la moneda impresa DOLARES y detecta una captura en pesos", async () => {
  const bytes = await pdfBbva({ moneda: "DOLARES" });
  const correcto = await informeOriginal(bytes, { ...lectura, currency: "USD" });
  assert.equal(correcto.coinciden, 4);
  assert.equal(correcto.diferencias, 0);
  const enPesos = await informeOriginal(bytes, lectura);
  assert.equal(enPesos.coinciden, 4);
  assert.ok(enPesos.diferencias > 0);
});

Deno.test("BBVA compara un original sin actividad mediante resumen y totales aun cuando no hay tabla", async () => {
  const bytes = await pdfBbva({ sinActividad: true });
  const vacia = { ...lectura, closing: 1000, credits: 0, debits: 0, creditCount: 0, debitCount: 0, lines: [] };
  const informe = await informeOriginal(bytes, vacia);
  assert.ok(informe.campos >= 9);
  assert.equal(informe.sinMovimientos, true);
  assert.equal(informe.impresas, 0);
  assert.equal(informe.ambiguos, 0);
  assert.equal(informe.sinTexto, 0);
  assert.equal(informe.diferencias, 0);
});

Deno.test("BBVA conserva una referencia cortada después de Ref. y el pie en un folio sin encabezado", async () => {
  const bytes = await pdfBbva({ referenciaPartida: true, pieEnSiguientePagina: true });
  const informe = await informeOriginal(bytes, lectura);
  assert.equal(informe.impresas, 4);
  assert.equal(informe.coinciden, 4);
  assert.equal(informe.diferencias, 0);
  assert.equal(informe.ambiguos, 0);
});

Deno.test("BBVA coteja los totales cuando su rótulo y sus cifras quedan en folios distintos", async () => {
  const informe = await informeOriginal(await pdfBbva({ piePartido: true }), lectura);
  assert.equal(informe.coinciden, 4);
  assert.equal(informe.diferencias, 0);
  assert.equal(informe.ambiguos, 0);
});

Deno.test("el sello BBVA toma el concepto impreso sólo cuando el resto coincide fila por fila", async () => {
  const bytes = await pdfBbva();
  const original = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const ids = { org: "ficticia", cuenta: crypto.randomUUID(), id: crypto.randomUUID() };
  const borrador = {
    ...lectura, lines: lectura.lines.map((linea, i) => ({
      ...linea, description: "Concepto abreviado", reference: i === 0 ? "0000000042 014" : linea.reference,
    })),
  };
  const peticiones: { p_lectura: Lectura; p_informe: Awaited<ReturnType<typeof informeOriginal>> }[] = [];
  const auth = {
    userId: "usuario-ficticio",
    adminClient: { rpc: (nombre: string, datos: (typeof peticiones)[number]) => {
      assert.equal(nombre, "banco_pdf_sellar");
      peticiones.push(datos);
      return { data: { lectura: datos.p_lectura, modelReport: "model_reported" } };
    } },
  } as unknown as AuthContext;

  const abreviado = await informeOriginal(bytes, {
    ...borrador, lines: borrador.lines.map((linea, i) => ({ ...linea, reference: lectura.lines[i].reference })),
  });
  assert.equal(abreviado.coinciden, 4);
  assert.equal(abreviado.diferencias, 4);
  const sellado = await sellarLectura(auth, ids, original, borrador, true);
  assert.deepEqual(sellado?.lectura, lectura);
  assert.deepEqual(peticiones[0]?.p_lectura, lectura);
  assert.equal(peticiones[0]?.p_informe.diferencias, 0);
  assert.equal(peticiones[0]?.p_informe.coinciden, 4);

  const [primera, ...resto] = borrador.lines;
  for (const cambiada of [{ ...primera, date: "2026-02-05" }, { ...primera, amount: -101 }]) {
    const discrepante = { ...borrador, lines: [cambiada, ...resto] };
    const resultado = await sellarLectura(auth, ids, original, discrepante, true);
    assert.deepEqual(resultado?.lectura, discrepante);
    assert.deepEqual(peticiones.at(-1)?.p_lectura, discrepante);
    assert.ok((peticiones.at(-1)?.p_informe.diferencias ?? 0) > 0);
  }
});

Deno.test("BBVA detecta el signo cambiado, fecha de liquidación, concepto distinto y un renglón repetido omitido", async () => {
  const bytes = await pdfBbva();
  const [abono, cargo, repetido, ajuste] = lectura.lines;
  const variantes = [
    [{ ...abono, amount: -101 }, cargo, repetido, ajuste],
    [{ ...abono, date: "2026-02-05" }, cargo, repetido, ajuste],
    [{ ...abono, settlementDate: "2026-02-04" }, cargo, repetido, ajuste],
    [{ ...abono, settlementDate: undefined }, cargo, repetido, ajuste],
    [{ ...abono, description: "SPEI DISTINTO" }, cargo, repetido, ajuste],
    [abono, cargo, ajuste],
  ];
  for (const lines of variantes) {
    const informe = await informeOriginal(bytes, { ...lectura, lines });
    assert.ok(informe.diferencias > 0);
  }
});

Deno.test("BBVA conserva la revisión cuando falta una referencia o el anexo simula ausencia de actividad", async () => {
  const sinReferencia = await informeOriginal(await pdfBbva({ omitirReferencia: true }), lectura);
  assert.ok(sinReferencia.diferencias || sinReferencia.pendientes || sinReferencia.ambiguos);

  const sinDetalle = await informeOriginal(await pdfBbva({ omitirDetalle: true }), { ...lectura, lines: [] });
  assert.equal(sinDetalle.sinMovimientos, false);
  assert.ok(sinDetalle.diferencias || sinDetalle.ambiguos || sinDetalle.sinTexto || sinDetalle.campos < 9);
});
