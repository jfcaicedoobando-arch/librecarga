import { expect, it, vi } from "vitest";
import { parseEstadoCuentaBBVA } from "../bbva";

vi.mock("@/lib/xlsx/readWorkbook", () => ({
  readWorkbook: async () => [
    ["FECHA", "DESCRIPCION", "REFERENCIA", "CARGO", "ABONO", "SALDO"],
    ["13/06/2026", "Transferencia", "REF", 38.21, null, 61.79],
  ],
}));

it("preserva celdas numéricas y abono vacío al leer el estado de cuenta de Excel", async () => {
  const file = new File(["demo"], "cuenta.xlsx");
  Object.defineProperty(file, "arrayBuffer", { value: async () => new ArrayBuffer(0) });
  const result = await parseEstadoCuentaBBVA(file);
  expect(result.ilegibles).toEqual([]);
  expect(result.movimientos).toMatchObject([{ concepto: "Transferencia", cargo: 38.21, saldo: 61.79 }]);
});
