import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AplicarAnticipoResumen, type ImportesFactura } from "../AplicarAnticipoResumen";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

const facturaBase: ImportesFactura = {
  subtotal: 1000,
  iva: 160,
  ieps: 0,
  retenciones: 0,
  total: 1160,
  pagado: 160,
  notasCredito: 0,
  saldo: 1000,
  moneda: "MXN",
};

const anticipoMxn = {
  id: "a1",
  moneda: "MXN",
  monto: 1500,
  aplicado: 200,
  disponible: 1300,
} as unknown as AnticipoProveedorRow;

describe("AplicarAnticipoResumen", () => {
  it("avisa cuando la factura queda totalmente cubierta", () => {
    render(<AplicarAnticipoResumen factura={facturaBase} anticipo={anticipoMxn} montoAplicar={1000} />);
    expect(screen.getByText("La factura queda totalmente cubierta.")).toBeInTheDocument();
    expect(screen.getByText("Saldo después de aplicar")).toBeInTheDocument();
  });

  it("muestra aviso cuando el monto excede el saldo por pagar", () => {
    render(<AplicarAnticipoResumen factura={facturaBase} anticipo={anticipoMxn} montoAplicar={1200} />);
    expect(screen.getByText(/El monto excede el saldo por pagar/)).toBeInTheDocument();
  });

  it("pide seleccionar anticipo cuando es null", () => {
    render(<AplicarAnticipoResumen factura={facturaBase} anticipo={null} montoAplicar={0} />);
    expect(screen.getByText("Selecciona un anticipo para ver el desglose.")).toBeInTheDocument();
  });

  it("advierte falta de TC al cruzar monedas sin paridad", () => {
    const anticipoUsd = { ...anticipoMxn, moneda: "USD" } as unknown as AnticipoProveedorRow;
    render(<AplicarAnticipoResumen factura={facturaBase} anticipo={anticipoUsd} montoAplicar={10} tc={null} />);
    expect(screen.getByText(/sin tipo de cambio oficial/)).toBeInTheDocument();
  });
});
