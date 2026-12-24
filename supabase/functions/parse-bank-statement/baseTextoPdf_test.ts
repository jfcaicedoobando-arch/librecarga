import { PDFDocument, StandardFonts, type PDFPage } from "pdf-lib";
import { compararTextoPdf } from "./cotejoTextoPdf.ts";
import { obtenerTextoEstadoPdf } from "./textoEstadoPdf.ts";

function igual(real: unknown, esperado: unknown) {
  if (JSON.stringify(real) !== JSON.stringify(esperado)) {
    throw new Error("El dato del estado ficticio difiere del esperado: " + JSON.stringify({ real, esperado }));
  }
}

const renglones = [
  { date: "2026-01-12", reference: "IGUAL12", amount: -12, description: "Retiro ficticio" },
  { date: "2026-01-12", reference: "IGUAL12", amount: -12, description: "Retiro ficticio" },
  { date: "2026-01-13", reference: "DEP-12", amount: 12, description: "Abono ficticio" },
  { date: "2026-01-13", reference: "", amount: 2, description: "Interes ficticio" },
  { date: "2026-01-14", reference: "", amount: -1.92, description: "IVA de prueba" },
];

type Impresor = (p: PDFPage, text: string, x: number, y: number, formato?: { derecha?: boolean; size?: number }) => void;
type Opciones = { vacio?: boolean; saldoInvalido?: boolean; fechaInvalida?: boolean; resumenInvalido?: boolean;
  faltaDetalle?: boolean; continua?: boolean };

function dibujarPortada(portada: PDFPage, imprimir: Impresor, { vacio, resumenInvalido }: Opciones) {
  imprimir(portada, "Banco Base, S.A. Muestra", 41, 200);
  const activo = {
    comisionesEfectivas: "12.00", depositos: "12.00", retiros: "12.00", intereses: "2.00",
    comisiones: resumenInvalido ? "14.00" : "13.00", descuentos: "1.00", iva: "1.92",
  };
  const valor = (campo: keyof typeof activo) => vacio ? "0.00" : activo[campo];
  const info = [
    ["NUMERO DE CUENTA", 318, 734.1, "700000000000007006", 546],
    ["DIVISA", 318, 723.7, "Dolar Americano", 546],
    ["PERIODO", 321, 620.4, "DEL 1/ENE/2026 AL 31/ENE/2026", 542.3],
    ["COMISIONES EFECTIVAMENTE", 318.8, 667.7, "", 546],
    ["COBRADAS (-)", 318.8, 657.4, valor("comisionesEfectivas"), 546],
  ] as const;
  for (const [label, x, y, valor, fin] of info) {
    imprimir(portada, label, x, y);
    if (valor) imprimir(portada, valor, fin, y, { derecha: true });
  }
  const cifras = [
    ["Saldo Inicial", "100.00", 483.7],
    ["Depósitos/Abonos ( + )", valor("depositos"), 467.7],
    ["Retiros/Cargos ( - )", valor("retiros"), 451.2],
    ["Intereses Pagados ( + )", valor("intereses"), 435.5],
    ["Comisiones Cobradas ( - )", valor("comisiones"), 418.9],
    ["Descuentos (+)", valor("descuentos"), 402.8],
    ["IVA sobre Comisiones ( - )", valor("iva"), 386.3],
    ["Saldo al Corte", vacio ? "100.00" : "88.08", 371.2],
  ] as const;
  for (const [label, valor, y] of cifras) {
    imprimir(portada, label, 41.4, y);
    imprimir(portada, valor, 288.2, y, { derecha: true });
  }
}

function titulos(page: PDFPage, imprimir: Impresor) {
  for (const [titulo, x] of [["FECHA", 39], ["CONCEPTO/REFERENCIA", 108.4], ["CARGOS", 378.5],
    ["ABONOS", 447.2], ["SALDO", 531.7]] as const) imprimir(page, titulo, x, 747);
}

type Renglon = { y: number; saldo: number; fechaInvalida: boolean; saldoInvalido: boolean };

function dibujarRenglon(page: PDFPage, imprimir: Impresor, row: typeof renglones[number],
  { y, saldo, fechaInvalida, saldoInvalido }: Renglon) {
  const dia = fechaInvalida ? "32" : row.date.slice(-2);
  imprimir(page, dia + "/01/2026", 41.1, y, { size: 7.37 });
  imprimir(page, row.description, 108.4, y + (row.reference ? 5 : 0));
  if (row.reference) imprimir(page, "Clave Rastreo: " + row.reference, 108.4, y - 5);
  imprimir(page, Math.abs(row.amount).toFixed(2), row.amount < 0 ? 414 : 482.3, y, { derecha: true });
  imprimir(page, ((saldo + (saldoInvalido ? 1 : 0)) / 100).toFixed(2), 559.5, y, { derecha: true });
}

function dibujarDetalle(pdf: PDFDocument, imprimir: Impresor, { vacio, continua, fechaInvalida, saldoInvalido }: Opciones) {
  let page = pdf.addPage([612, 792]);
  titulos(page, imprimir);
  imprimir(page, "01/01/2026", 41.1, 733, { size: 7.37 });
  imprimir(page, "SALDO INICIAL", 108.4, 733);
  imprimir(page, "100.00", 559.5, 733, { derecha: true });
  let saldo = 10_000;
  let y = 700;
  for (const [i, row] of (vacio ? [] : renglones).entries()) {
    if (i === 2 && continua) {
      imprimir(page, "CONTINUA EN LA SIGUIENTE PAGINA", 424, 66);
      page = pdf.addPage([612, 792]);
      titulos(page, imprimir);
      y = 700;
    }
    saldo += Math.round(row.amount * 100);
    dibujarRenglon(page, imprimir, row, {
      y, saldo, fechaInvalida: fechaInvalida === true && i === 0, saldoInvalido: saldoInvalido === true && i === 1,
    });
    y -= 26;
  }
  imprimir(page, "SALDO FINAL", 350.9, 550);
}

async function original(opciones: Opciones = {}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const imprimir: Impresor = (page, text, x, y, { derecha = false, size = 8 } = {}) =>
    page.drawText(text, { x: derecha ? x - font.widthOfTextAtSize(text, size) : x, y, size, font });
  dibujarPortada(pdf.addPage([612, 792]), imprimir, opciones);
  if (!opciones.faltaDetalle) dibujarDetalle(pdf, imprimir, opciones);
  return (await pdf.save()).buffer as ArrayBuffer;
}

Deno.test("BASE coteja cabecera, comisiones netas, IVA y renglones repetidos", async () => {
  const conceptos: string[] = [];
  const pdf = await obtenerTextoEstadoPdf(await original(), (texto, indice) => { conceptos[indice] = texto; });
  igual([pdf.formato, pdf.campos.length, pdf.ambiguos], ["base", 9, 0]);
  igual(pdf.movimientos, renglones.map(row => ({
    pagina: 2, fecha: row.date, centavos: Math.round(row.amount * 100), referencia: row.reference,
  })));
  igual(conceptos, renglones.map(row => row.description));
  const lectura = {
    bank: "BASE", from: "2026-01-01", to: "2026-01-31", accountLast4: "7006", currency: "USD",
    opening: 100, closing: 88.08, pages: 2, credits: 14, debits: 25.92,
    lines: renglones.map(row => ({ ...row, page: 2 })),
  };
  const ok = compararTextoPdf(pdf, lectura);
  igual([ok.comparados, ok.coincidencias, ok.diferencias.length], [9, 5, 0]);
  const netoIgual = compararTextoPdf(pdf, { ...lectura, lines: lectura.lines.filter((_, i) => i !== 1 && i !== 2) });
  igual([netoIgual.coincidencias, netoIgual.diferencias.length], [3, 2]);
  igual(compararTextoPdf(pdf, { ...lectura, credits: 13 }).diferencias.length, 1);
  const fechaNoImpresa = lectura.lines.map(row => ({ ...row, settlementDate: row.date }));
  igual(compararTextoPdf(pdf, { ...lectura, lines: fechaNoImpresa }).diferencias.length, 5);
});

Deno.test("BASE acredita cero sólo con el detalle y los importes completos", async () => {
  const completo = await obtenerTextoEstadoPdf(await original({ vacio: true }));
  igual([completo.formato, completo.campos.length, completo.movimientos.length, completo.sinMovimientos], ["base", 9, 0, [2]]);
  const incompleto = await obtenerTextoEstadoPdf(await original({ vacio: true, faltaDetalle: true }));
  igual([incompleto.formato, incompleto.ambiguos, incompleto.sinMovimientos], ["base", 1, []]);
});

Deno.test("BASE rechaza saldos intermedios, fechas y descuentos incongruentes", async () => {
  for (const control of [{ saldoInvalido: true }, { fechaInvalida: true }, { resumenInvalido: true }]) {
    const pdf = await obtenerTextoEstadoPdf(await original(control));
    igual([pdf.formato, pdf.campos.length, pdf.ambiguos, pdf.movimientos.length], ["base", 0, 1, 0]);
  }
});

Deno.test("BASE conserva fechas, importes y páginas cuando el detalle continúa", async () => {
  const pdf = await obtenerTextoEstadoPdf(await original({ continua: true }));
  igual([pdf.formato, pdf.paginas, pdf.campos.length, pdf.ambiguos], ["base", 3, 9, 0]);
  igual(pdf.movimientos.map(m => m.pagina), [2, 2, 3, 3, 3]);
  igual(pdf.movimientos.map(m => m.centavos), [-1200, -1200, 1200, 200, -192]);
});
