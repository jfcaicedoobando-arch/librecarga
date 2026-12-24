// @vitest-environment node
import { PDFDocument } from "pdf-lib";
import { expect, it } from "vitest";
import { obtenerTextoEstadoPdf } from "../../../../../supabase/functions/parse-bank-statement/textoEstadoPdf.ts";

it("abre el PDF real en memoria, conserva la portada vacía y las dos cuotas impresas", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const pagina = pdf.addPage();
  const cuota = "2026-10-01 A1234 Cargo 12.40 Cuota";
  pagina.drawText(["BBVA", "Cuenta 00004321", "Moneda USD", cuota, cuota].join("\n"));
  const e = await obtenerTextoEstadoPdf(Uint8Array.from(await pdf.save()).buffer);
  expect(e.paginas).toBe(2);
  expect(e.sinTexto).toEqual([1]);
  expect(e.campos).toHaveLength(3);
  expect(e.movimientos).toEqual(Array(2).fill({ pagina: 2, fecha: "2026-10-01", referencia: "A1234", centavos: -1240 }));
});

it("rechaza originales dañados o fuera de límite", async () => {
  for (const n of [0, 123, 10 * 1024 * 1024 + 1]) await expect(obtenerTextoEstadoPdf(new ArrayBuffer(n))).rejects.toThrow();
});