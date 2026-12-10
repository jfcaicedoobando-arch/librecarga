import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  calcularTotalesPorMoneda,
  formatPorMoneda,
  type FacturaTotalizable,
} from "./totales.ts";

const AHORA = new Date("2026-08-10T12:00:00Z");

function factura(p: Partial<FacturaTotalizable>): FacturaTotalizable {
  return {
    total: 0,
    saldo: 0,
    moneda: "MXN",
    fecha_vencimiento: null,
    estado: "Emitida",
    ...p,
  };
}

Deno.test("M9 · agrupa totales por moneda sin sumar divisas distintas", () => {
  const totales = calcularTotalesPorMoneda(
    [
      factura({ total: 1000, saldo: 1000, moneda: "MXN" }),
      factura({ total: 500, saldo: 200, moneda: "USD" }),
    ],
    AHORA,
  );
  assertEquals(totales.length, 2);
  assertEquals(totales[0], { moneda: "MXN", total: 1000, saldo: 1000, vencido: 0 });
  assertEquals(totales[1], { moneda: "USD", total: 500, saldo: 200, vencido: 0 });
  assertEquals(formatPorMoneda(totales, "saldo"), "1,000.00 MXN · 200.00 USD");
});

Deno.test("M9 · la factura parcialmente pagada vencida entra al vencido", () => {
  const totales = calcularTotalesPorMoneda(
    [
      factura({
        total: 1000,
        saldo: 400,
        estado: "Parcialmente pagada",
        fecha_vencimiento: "2026-07-01",
      }),
    ],
    AHORA,
  );
  assertEquals(totales[0].vencido, 400);
});

Deno.test("M9 · no cuenta como vencido lo liquidado ni lo que aún no vence", () => {
  const totales = calcularTotalesPorMoneda(
    [
      factura({ total: 100, saldo: 0, estado: "Pagada", fecha_vencimiento: "2026-01-01" }),
      factura({ total: 100, saldo: 100, fecha_vencimiento: "2026-12-01" }),
    ],
    AHORA,
  );
  assertEquals(totales[0].vencido, 0);
  assertEquals(totales[0].saldo, 100);
});

Deno.test("M9 · moneda nula se trata como MXN y lista vacía no truena", () => {
  const totales = calcularTotalesPorMoneda([factura({ total: 50, saldo: 50, moneda: null })], AHORA);
  assertEquals(totales[0].moneda, "MXN");
  assertEquals(formatPorMoneda([], "total"), "0.00 MXN");
});

Deno.test("FC-H03 · sólo vence al cambiar el día en México, también con estado histórico Pagada", () => {
  const fila = factura({ saldo: 100, estado: "Pagada", fecha_vencimiento: "2026-12-09" });
  for (const [hora, esperado] of [["2026-12-09T23:59:59Z", 0], ["2026-12-10T00:00:00Z", 0],
    ["2026-12-10T05:59:59Z", 0], ["2026-12-10T06:00:00Z", 100]] as const) {
    assertEquals(calcularTotalesPorMoneda([fila], new Date(hora))[0].vencido, esperado);
  }
});
