import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DialogTimbrarFactura } from "../DialogTimbrarFactura";

const context = vi.hoisted(() => ({ ambiente: "sandbox", factura: { total: 116, moneda: "MXN" } }));
vi.mock("@/features/facturacion/hooks/useTimbradoContext", () => ({ useTimbradoContext: () => context }));
vi.mock("@/features/facturacion/hooks/useConceptosFactura", () => ({ useConceptosFactura: () => ({ data: [] }) }));
vi.mock("@/features/facturacion/hooks/useTimbrarFacturaDialog", () => ({
  useTimbrarFacturaDialog: () => ({ usoCfdi: "G03", formaPago: "03", metodoPago: "PUE" }),
}));
vi.mock("@/features/facturacion/utils/estadoTimbrado", () => ({
  buildEstadoTimbrado: () => ({ checks: [], advertencias: [], puedeTimbrar: true, esFastPath: true }),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "admin" }) }));
vi.mock("../ReferenciasEmbarquePreview", () => ({ ReferenciasEmbarquePreview: () => null }));
vi.mock("@/features/contabilidad", () => ({
  InvoiceStatus: ({ id, kind }: { id: string; kind: string }) => <p>Estado de {kind} {id}</p>,
}));

describe("Revisión contable antes de timbrar", () => {
  it("consulta solo la factura real cuando el diálogo está abierto", () => {
    const show = (open: boolean) => <DialogTimbrarFactura open={open} onOpenChange={vi.fn()} facturaId="venta-23" />;
    context.ambiente = "sandbox";
    const { rerender } = render(show(true));
    expect(screen.getByText("Sandbox (pruebas)")).toBeVisible();
    expect(screen.queryByText(/Estado de sale/)).not.toBeInTheDocument();
    context.ambiente = "live";
    rerender(show(true));
    expect(screen.getByText("Estado de sale venta-23")).toBeVisible();
    rerender(show(false));
    expect(screen.queryByText(/Estado de sale/)).not.toBeInTheDocument();
  });
});
