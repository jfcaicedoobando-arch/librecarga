import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { compararTextoPdf, type EvidenciaTextoPdf } from "./cotejoTextoPdf.ts";

const filas = [
  { page: 1, date: "2026-02-04", settlementDate: "2026-02-05", reference: "R01", amount: 101 },
  { page: 1, date: "2026-02-06", settlementDate: "2026-02-06", reference: "R02", amount: -25 },
  { page: 1, date: "2026-02-08", settlementDate: "2026-02-09", reference: "R03", amount: 25 },
  { page: 1, date: "2026-02-10", settlementDate: "2026-02-10", reference: "R04", amount: -50 },
];
const [abono, cargo, compensacion, ultimo] = filas;
const liquidacionErronea = { ...abono, settlementDate: "2026-02-06" };
const lectura = {
  bank: "BBVA", currency: "MXN", accountLast4: "4321", from: "2026-02-01", to: "2026-02-28",
  opening: 1000, closing: 1051, credits: 126, debits: 75, pages: 1, lines: filas,
};
const pdf: EvidenciaTextoPdf = {
  formato: "bbva", campos: [{ campo: "closing", valor: 105100, pagina: 1 }],
  paginas: 1, sinTexto: [], sinMovimientos: [], ambiguos: 0,
  movimientos: filas.map(fila => ({
    pagina: fila.page, fecha: fila.date, fechaLiquidacion: fila.settlementDate,
    referencia: fila.reference, centavos: fila.amount * 100,
  })),
};

Deno.test("el cotejo completo conserva el orden y la comparación de liquidación por fila", () => {
  assertEquals(compararTextoPdf(pdf, lectura), { diferencias: [], comparados: 1, coincidencias: 4, pendientes: 0 });
  const cambiada = compararTextoPdf(pdf, { ...lectura, lines: [liquidacionErronea, cargo, compensacion, ultimo] });
  assertEquals(cambiada.diferencias, ["Pág. 1 · Fecha de liquidación distinta en la fila 1."]);
  const desorden = compararTextoPdf(pdf, { ...lectura, lines: [cargo, abono, compensacion, ultimo] });
  assertEquals(desorden.diferencias, ["El orden de los movimientos difiere a partir de la fila 1."]);
});

Deno.test("el cotejo parcial señala omisiones compensadas y una liquidación inequívoca", () => {
  assertEquals(lectura.opening + abono.amount + ultimo.amount, lectura.closing);
  const omisiones = compararTextoPdf(pdf, { ...lectura, lines: [abono, ultimo] });
  assertEquals(omisiones.diferencias.filter(diferencia => diferencia.endsWith("PDF ×1 · lectura ×0")).length, 2);
  const combinado = compararTextoPdf(pdf, { ...lectura, lines: [liquidacionErronea, ultimo] });
  assertEquals(combinado, {
    ...omisiones,
    diferencias: [...omisiones.diferencias, "Pág. 1 · Fecha de liquidación distinta en el renglón capturado 1."],
  });
});

Deno.test("el cotejo parcial conserva la ambigüedad de liquidación de referencias repetidas", () => {
  const [primera] = pdf.movimientos;
  const repetido = { ...pdf, movimientos: [primera, { ...primera, fechaLiquidacion: "2026-02-07" }, ...pdf.movimientos.slice(1)] };
  const duplicado = { ...liquidacionErronea, settlementDate: "2026-02-08" };
  for (const [original, lines] of [
    [repetido, [liquidacionErronea, ultimo]],
    [pdf, [liquidacionErronea, duplicado, ultimo]],
    [repetido, [liquidacionErronea, duplicado, ultimo]],
    [pdf, [{ ...liquidacionErronea, amount: -liquidacionErronea.amount }, ultimo]],
  ] as const) {
    const reporte = compararTextoPdf(original, { ...lectura, lines: [...lines] });
    assertEquals(reporte.diferencias.some(diferencia => diferencia.includes("Fecha de liquidación")), false);
    assertEquals(reporte.diferencias.some(diferencia => diferencia.includes("lectura ×0")), true);
  }
});
