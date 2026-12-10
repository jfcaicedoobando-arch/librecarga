import { describe, expect, it } from "vitest";
import { demorasPendientes, esDemoraPendiente, motivoRechazoValido } from "../demorasAutorizacion";

describe("demoras por autorizar", () => {
  it("sólo cuenta demoras pendientes y vivas", () => {
    expect(esDemoraPendiente({ id: "1", autorizacion_estado: "pendiente" })).toBe(true);
    expect(esDemoraPendiente({ id: "2", autorizacion_estado: "autorizada" })).toBe(false);
    expect(esDemoraPendiente({ id: "3", autorizacion_estado: "no_aplica" })).toBe(false);
    expect(esDemoraPendiente({ id: "4", autorizacion_estado: "pendiente", deleted_at: "2026-12-03" })).toBe(false);
  });

  it("reúne costos y ventas pendientes con su monto y moneda", () => {
    const r = demorasPendientes(
      [{ id: "c1", autorizacion_estado: "pendiente", concepto: "Demoras", monto: 480, moneda: "USD" },
       { id: "c2", autorizacion_estado: "autorizada", concepto: "Demoras", monto: 900, moneda: "USD" }],
      [{ id: "v1", autorizacion_estado: "pendiente", descripcion: "Demora cliente", total: 600, moneda: "USD" }],
    );
    expect(r).toEqual([
      { id: "c1", tipo: "costo", descripcion: "Demoras", monto: 480, moneda: "USD", revision: "" },
      { id: "v1", tipo: "venta", descripcion: "Demora cliente", monto: 600, moneda: "USD", revision: "" },
    ]);
  });

  it("exige motivo de rechazo de 5 a 500 caracteres", () => {
    expect(motivoRechazoValido("  no ")).toBe(false);
    expect(motivoRechazoValido("Días mal calculados")).toBe(true);
    expect(motivoRechazoValido("x".repeat(501))).toBe(false);
  });
});
