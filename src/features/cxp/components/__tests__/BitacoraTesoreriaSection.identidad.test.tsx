import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/features/auditoria", () => ({ useBitacora: mocks.query }));
vi.mock("@/features/tesoreria", () => ({ useCuentasBancarias: () => ({ data: [] }) }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: "empresa-a" }) }));
vi.mock("../BitacoraTesoreriaExportButtons", () => ({
  BitacoraTesoreriaExportButtons: ({ facturaId, filas }: { facturaId: string; filas: unknown[] }) =>
    <div data-testid="export" data-count={filas.length}>{facturaId}</div>,
}));

import { BitacoraTesoreriaSection } from "../BitacoraTesoreriaSection";

describe("bitácora: identidad y snapshot de la misma factura", () => {
  it("no exporta las filas retenidas mientras cambia la factura consultada", () => {
    mocks.query.mockReturnValue({ data: { datos: [] }, isLoading: false, isPlaceholderData: true });
    render(<BitacoraTesoreriaSection facturaId="factura-b" monedaFactura="MXN" />);
    expect(screen.queryByTestId("export")).not.toBeInTheDocument();
    expect(mocks.query).toHaveBeenCalledWith(expect.objectContaining({ entidadId: "factura-b" }));
  });

  it("entrega al exportador el ID de la factura que produjo las filas", () => {
    mocks.query.mockReturnValue({ data: { datos: [] }, isLoading: false, isPlaceholderData: false });
    render(<BitacoraTesoreriaSection facturaId="factura-a" monedaFactura="MXN" />);
    expect(screen.getByTestId("export")).toHaveTextContent("factura-a");
  });

  it("FIN116-009 usa el historial completo para el contador y la exportación", () => {
    const datos = Array.from({ length: 51 }, (_, i) => ({
      id: i, accion: "pagar", created_at: "2026-12-01T18:00:00Z", usuario_email: "operador@example.invalid",
      detalles: { monto: 10 },
    }));
    mocks.query.mockReturnValue({ data: { datos, total: 51 } });
    render(<BitacoraTesoreriaSection facturaId="factura-a" monedaFactura="MXN" />);
    expect(screen.getByText("51 de 51 movimientos")).toBeInTheDocument();
    expect(screen.getByTestId("export")).toHaveAttribute("data-count", "51");
    expect(mocks.query).toHaveBeenCalledWith({
      entidadId: "factura-a", organizationId: "empresa-a", historialPagoProveedor: true,
    });
  });

  it("FIN116-010 distingue investigación fallida de un historial sin pagos", () => {
    const refetch = vi.fn();
    mocks.query.mockReturnValue({ isError: true, refetch });
    const { rerender } = render(<BitacoraTesoreriaSection facturaId="factura-a" monedaFactura="MXN" />);
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo consultar la bitácora");
    expect(screen.queryByTestId("export")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();
    mocks.query.mockReturnValue({ data: { datos: [] } });
    rerender(<BitacoraTesoreriaSection facturaId="factura-a" monedaFactura="MXN" />);
    expect(screen.getByText("Aún no hay movimientos de tesorería para esta factura.")).toBeInTheDocument();
  });
});

it("mantiene la corrección resumida y revela el historial y controles al solicitarlos", () => {
  mocks.query.mockReturnValue({ data: { datos: [
    { id: "pago", accion: "corregir_pago_proveedor", created_at: "2026-10-08T14:00:00Z",
      usuario_email: "prueba@example.test", detalles: { anterior: "a", nueva: "b", motivo: "Revisión de cuenta" } },
  ] } });
  render(<BitacoraTesoreriaSection facturaId="f" monedaFactura="MXN" compacta />);
  expect(screen.getByText(/Pago corregido · Cuenta anterior → Cuenta nueva/)).toBeVisible();
  expect(screen.getByTestId("export")).not.toBeVisible();
  fireEvent.click(screen.getByText(/Ver bitácora de tesorería/));
  expect(screen.getByTestId("export")).toBeVisible();
  expect(screen.getByText("Motivo · Revisión de cuenta")).toBeVisible();
});

it("mantiene el registro histórico y distingue la corrección con su actor y motivo", () => {
  mocks.query.mockReturnValue({ data: { datos: [
    { id: "inicio", accion: "pagar", created_at: "2026-08-28T10:00:00Z",
      usuario_email: "tesoreria@example.test", detalles: { cuenta_bancaria_id: "anterior" } },
    { id: "correccion", accion: "corregir_pago_proveedor", created_at: "2026-08-31T15:00:00Z",
      usuario_email: "", usuario_id: "aabb1234-prueba",
      detalles: { anterior: "anterior", nueva: "nueva", motivo: "Pago de Gong cotejado en el PDF" } },
  ] } });
  render(<BitacoraTesoreriaSection facturaId="factura-a" monedaFactura="MXN" />);
  expect(screen.getByText("Cuenta al registrar · Cuenta bancaria")).toBeInTheDocument();
  expect(screen.getByText("Pago corregido")).toBeInTheDocument();
  expect(screen.getByText("Cuenta anterior → Cuenta nueva")).toBeInTheDocument();
  expect(screen.getByText(/Usuario aabb1234/)).toBeInTheDocument();
  expect(screen.getByText("Motivo · Pago de Gong cotejado en el PDF")).toBeInTheDocument();
});
