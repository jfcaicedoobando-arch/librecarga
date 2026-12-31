import { describe, expect, it } from "vitest";
import { accionesLiquidacion } from "../aprobacionLiquidacion";

const generada = { estado: "Generada", fecha_pago: null, aprobada_at: null };
const aprobada = { ...generada, aprobada_at: "2026-12-31T10:00:00Z" };

describe("aprobación previa al pago de comisiones", () => {
  it("sin aprobación nadie puede pagar, ni siquiera quien sí paga", () => {
    for (const rol of ["contador", "tesorero", "admin_org", "admin", "super_admin"]) {
      expect(accionesLiquidacion(generada, rol).puedePagar).toBe(false);
    }
    expect(accionesLiquidacion(generada, "contador").etiqueta).toBe("Por aprobar");
  });

  it("aprueban gerencia y administración; contabilidad y tesorería no", () => {
    for (const rol of ["gerente_comercial", "gerente_operaciones", "admin_org", "admin", "super_admin"]) {
      expect(accionesLiquidacion(generada, rol).puedeAprobar).toBe(true);
    }
    for (const rol of ["contador", "tesorero", "gerente_visor", "vendedor", null]) {
      expect(accionesLiquidacion(generada, rol).puedeAprobar).toBe(false);
    }
  });

  it("ya aprobada, pagan contabilidad, tesorería y administración; gerencia no", () => {
    for (const rol of ["contador", "tesorero", "admin_org"]) {
      expect(accionesLiquidacion(aprobada, rol)).toMatchObject({ puedePagar: true, puedeAprobar: false });
    }
    expect(accionesLiquidacion(aprobada, "gerente_comercial").puedePagar).toBe(false);
    expect(accionesLiquidacion(aprobada, "contador").etiqueta).toBe("Aprobada · por pagar");
  });

  it("pagada o cancelada no ofrece acciones", () => {
    const pagada = { estado: "Pagada", fecha_pago: "2026-12-31", aprobada_at: aprobada.aprobada_at };
    const cancelada = { estado: "Cancelada", fecha_pago: null, aprobada_at: null };
    for (const l of [pagada, cancelada]) {
      expect(accionesLiquidacion(l, "admin_org")).toEqual({
        etiqueta: l.estado, puedeAprobar: false, puedePagar: false, puedeCancelar: false,
      });
    }
  });
});
