import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { ClienteDocumentosTab } from "../ClienteDocumentosTab";

vi.mock("@/features/cliente/hooks/useClienteDocumentos", () => ({
  useClienteDocumentos: () => ({ data: [] }), useSubirDocumentoCliente: () => ({}), useEliminarDocumentoCliente: () => ({}),
}));
vi.mock("@/features/facturacion/hooks/useFacturasHistoricas", () => ({
  useFacturasHistoricas: (cliente: string, empresa: string) => ({
    data: cliente === "cliente" && empresa === "empresa" ? [{
      id: "qa", folio: "939", factura: null, fecha: "2026-06-19", moneda: "USD", subtotal: 26000, iva: 100,
      total: 26100, uuid: "00000000-1111-4222-8333-000000000004", tc: 18, estado: "ausente",
    }] : [],
  }),
}));
vi.mock("@/components/shared/dataTable/ResponsiveDataTable", () => ({ ResponsiveDataTable: () => null }));

it("muestra las fichas históricas sólo en la empresa del expediente", () => {
  const tab = (empresa: string) => <MemoryRouter>
    <ClienteDocumentosTab clienteId="cliente" organizationId={empresa} conCredito={false} canEdit={false} />
  </MemoryRouter>;
  const { rerender } = render(tab("empresa"));
  expect(screen.getByText(/939 · USD 26,100.00/)).toBeVisible();
  rerender(tab("otra"));
  expect(screen.queryByText("Facturas del ERP anterior")).toBeNull();
});
