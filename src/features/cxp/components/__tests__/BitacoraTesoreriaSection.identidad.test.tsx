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
