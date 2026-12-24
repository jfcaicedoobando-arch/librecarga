import { expect, it } from "vitest";
import { compararTextoPdf, evidenciaTextoPdf } from "../../../../../supabase/functions/parse-bank-statement/cotejoTextoPdf.ts";
import { lecturaVacia, type LecturaPdf } from "../estadoPdf";

const impresa = "2026-10-01 A-45678 Cargo 12.40 Cuota";
const fila = { id: crypto.randomUUID(), date: "2026-10-01", reference: "A-45678", amount: -12.40, description: "Cuota", page: 2 };
const lectura: LecturaPdf = {
  ...lecturaVacia(), pages: 2, bank: "BBVA", currency: "USD", accountLast4: "4321",
  opening: 1200, closing: 1187.60, lines: [fila], debits: 12.40, credits: 0,
};
const dos = { ...lectura, lines: [fila, { ...fila, id: crypto.randomUUID() }] };
const pdf = evidenciaTextoPdf([["BBVA", "Cuenta 99994321", "Moneda USD", "Saldo inicial 1,200.00", "Final 1187.60"], [impresa]]);

it.each([{ date: "2026-10-02" }, { reference: "A-45679" }, { amount: 12.40 }, { amount: -12.41 }, { page: 1 }])(
  "detecta un dato modificado aunque cuadren los totales originales %j", (cambio) => {
    const r = compararTextoPdf(pdf, { ...lectura, lines: [{ ...fila, ...cambio }] });
    expect(r).toMatchObject({ comparados: 5, coincidencias: 0, pendientes: 1 });
    expect(r.diferencias).toHaveLength(1);
    expect(r.diferencias[0]).toContain("2026-10-01 · Ref. …-45678 · -12.40 · PDF ×1 · lectura ×0");
  },
);

it("conserva repeticiones idénticas y detecta filas faltantes o duplicadas en la lectura", () => {
  const repetido = evidenciaTextoPdf([[], [impresa, impresa]]);
  expect(compararTextoPdf(repetido, dos)).toMatchObject({ diferencias: [], coincidencias: 2, pendientes: 0 });
  expect(compararTextoPdf(repetido, lectura).diferencias[0]).toContain("PDF ×2 · lectura ×1");
  expect(compararTextoPdf(pdf, dos).diferencias[0]).toContain("PDF ×1 · lectura ×2");
  expect(compararTextoPdf(pdf, lectura)).toMatchObject({ diferencias: [], comparados: 5, coincidencias: 1 });
  expect(JSON.stringify(pdf)).not.toMatch(/99994321|Cuota/);
});

it("no inventa signos, fechas, importes, texto o valores de campos ambiguos", () => {
  const e = evidenciaTextoPdf([[], ["2026-02-30 A Cargo 10.00", "2026-01-01 A Pago 10.00", "2026-01-01 A Cargo 12,40",
    "Inicio 1.234,00 Fin 0", "Moneda USD", "Moneda MXN", "Total de abonos 1,23.45", "A-45678 2026-10-01 -12.40 Cuota"]]);
  expect(e).toMatchObject({ campos: [], movimientos: [], sinTexto: [1], ambiguos: 1 });
  expect(compararTextoPdf(e, lectura)).toMatchObject({ diferencias: [], coincidencias: 0, pendientes: 1 });
});

it("acepta importes con signo solo en la columna declarada, sin adjudicar totales aislados a BASE", () => {
  const e = evidenciaTextoPdf([["Banco Base", "Cargos 7.00"], ["Referencia Fecha Cantidad Concepto", "A-45678 2026-10-01 -12.40 Cuota"]]);
  expect(compararTextoPdf(e, { ...lectura, bank: "BASE" })).toMatchObject({ diferencias: [], coincidencias: 1, comparados: 1 });
});

it("detecta saldos y páginas distintos y el texto explícito sin movimientos", () => {
  const e = evidenciaTextoPdf([["Inicio 1300.00 Fin 1287.60", "sin movimientos"]]);
  const r = compararTextoPdf(e, lectura);
  expect(r.diferencias).toHaveLength(4);
  expect(r.diferencias.join(" ")).toContain("Saldo inicial · PDF 1300.00 · lectura 1200.00");
});