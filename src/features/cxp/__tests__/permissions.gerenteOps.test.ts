import { describe, expect, it } from "vitest";
import { computeFacturaFlags } from "@/features/cxp/components/DialogDetallePagosProveedor.flags";
import type { FacturaCxP } from "@/features/cxp/services";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";

const facturaAprobada = {
  id: "f-1",
  estado: "Vigente",
  estado_aprobacion: "aprobada",
  saldo: 1000,
  pagado: 0,
} as FacturaCxP;

describe("CxP · permisos de gerente_operaciones", () => {
  it("oculta Registrar pago y acciones de edición cuando canEdit y canPagar son false", () => {
    expect(computeFacturaFlags(facturaAprobada, false, false)).toEqual({
      aprobada: true,
      pagable: false,
      puedeEliminar: false,
      puedeCerrarSinPago: false,
    });
  });

  it("permite editar/eliminar al capturista sin habilitar Registrar pago", () => {
    expect(computeFacturaFlags(facturaAprobada, true, false)).toEqual({
      aprobada: true,
      pagable: false,
      puedeEliminar: true,
      puedeCerrarSinPago: false,
    });
  });

  it("restringe /compras/por-aprobar a roles con APROBAR_FACTURA_PROVEEDOR", () => {
    expect(hasRouteAccess("gerente_operaciones", "/compras/por-aprobar")).toBe(false);
    expect(hasRouteAccess("auxiliar_contable", "/compras/por-aprobar")).toBe(false);
    expect(hasRouteAccess("contador", "/compras/por-aprobar")).toBe(true);
    expect(hasRouteAccess("admin", "/compras/por-aprobar")).toBe(true);
  });
});
