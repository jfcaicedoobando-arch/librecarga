import { expect, it } from "vitest";
import {
  bancoPdf, lecturaPdf, lecturaVacia, periodoPdf, revisarLecturaPdf, totalesPdf, type LecturaPdf,
} from "../estadoPdf";

const cuenta = { id: "a", organization_id: "org", banco: "Banco BASE", numero_cuenta: "10 02-4567", moneda: "USD" };
const periodo = periodoPdf("2026-02");
const linea = {
  id: crypto.randomUUID(), date: periodo.from, amount: -0.33, reference: "A", description: "Cargo", page: 2,
};
const lectura: LecturaPdf = {
  ...lecturaVacia(), ...periodo, bank: "BASE", accountLast4: "4567", currency: "USD",
  opening: 0.30, closing: 0.07, credits: 0.10, debits: 0.33, creditCount: 1, debitCount: 1,
  pages: 3, readPages: [1, 2, 3],
  lines: [{ ...linea, id: crypto.randomUUID(), page: 1, amount: 0.1, description: "Abono" }, linea],
};
const validar = (datos: Partial<LecturaPdf>) => revisarLecturaPdf({ ...lectura, ...datos }, cuenta, periodo);

it("cuenta en centavos y respeta febrero incluso en año bisiesto", () => {
  expect(periodo.to).toBe("2026-02-28");
  expect(periodoPdf("2028-02").to).toBe("2028-02-29");
  expect(totalesPdf(lectura)).toEqual({ credits: 10, debits: 33, creditCount: 1, debitCount: 1 });
  expect(validar({})).toEqual([]);
});

it.each([
  ["BBVA México", "MXN"], ["BBVA", "USD"], ["BANCO BASE", "MXN"], ["Base", "USD"],
] as const)("admite %s en %s", (banco, moneda) => {
  const datos = { ...lectura, bank: bancoPdf(banco), currency: moneda };
  expect(revisarLecturaPdf(datos, { ...cuenta, banco, moneda }, periodo)).toEqual([]);
});

it("detecta un par omitido e invertido aunque el saldo final coincida", () => {
  expect(validar({ creditCount: 2, debitCount: 2, credits: 30.10, debits: 30.33 })).toHaveLength(2);
  expect(validar({ creditCount: 2, debitCount: 2 })).toHaveLength(2);
  expect(validar({ credits: 30.10, debits: 30.33 })).toHaveLength(2);
  expect(validar({ closing: 0.53, lines: lectura.lines.map((l) => ({ ...l, amount: -l.amount })) })).toHaveLength(2);
});

it("distingue un estado en ceros de una lectura vacía", () => {
  const vacio = { lines: [], debitCount: 0, creditCount: 0, debits: 0, credits: 0, closing: 0.30 };
  expect(validar(vacio)).toEqual([]);
  expect(validar({ ...vacio, credits: null })).not.toEqual([]);
  expect(validar({ ...vacio, debitCount: null })).not.toEqual([]);
  expect(validar(lecturaVacia())).not.toEqual([]);
});

it.each<Partial<LecturaPdf>>([
  { currency: "MXN" }, { bank: "BBVA" }, { bank: null }, { accountLast4: "4566" }, { opening: null },
  { closing: 0.06 }, { credits: 0.10000001 }, { from: "2026-02-02" }, { to: "2026-02-29" },
  { readPages: [1, 2] }, { readPages: [1, 2, 2] }, { readPages: [1, 2, 4] }, { pages: 0 },
])("bloquea errores de cabecera, periodo, moneda, totales o páginas (%#)", (cambio) => {
  expect(validar(cambio)).not.toEqual([]);
});

it.each([{ date: "2026-03-01" }, { date: "" }, { date: "2026-02-31" }, { description: " " }, { page: 4 },
  { id: lectura.lines[0].id }, { amount: -0.3301 }])("bloquea filas inválidas (%#)", (cambio) => {
  expect(validar({ lines: [lectura.lines[0], { ...linea, ...cambio }] })).not.toEqual([]);
});

it("conserva movimientos iguales con identificadores distintos sin confundirlos con doble captura", () => {
  const lines = [...lectura.lines, { ...linea, id: crypto.randomUUID() }];
  expect(validar({ lines, debits: 0.66, debitCount: 2, closing: -0.26 })).toEqual([]);
  expect(lecturaPdf.safeParse({ ...lectura, lines: Array(5001).fill(linea) }).success).toBe(false);
});
