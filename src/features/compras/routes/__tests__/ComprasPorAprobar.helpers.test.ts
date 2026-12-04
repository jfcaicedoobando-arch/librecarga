import { describe, expect, it } from "vitest";
import { sumarFacturasPorMoneda } from "../ComprasPorAprobar.helpers";
import type { FacturaCxP } from "@/features/cxp/services";

describe("sumarFacturasPorMoneda (/compras/por-aprobar)", () => {
  it("suma el saldo neto pendiente (descontando notas de crédito) en lugar del total bruto", () => {
    const rows = [
      { id: "1", moneda: "MXN", total: 11600, notas_credito: 1600, saldo: 10000 },
      { id: "2", moneda: "USD", total: 500, notas_credito: 100, saldo: 400 },
      { id: "3", moneda: "MXN", total: 2000, notas_credito: 0, saldo: 2000 },
    ] as unknown as FacturaCxP[];

    expect(sumarFacturasPorMoneda(rows)).toEqual({ MXN: 12000, USD: 400, EUR: 0 });
  });
});
