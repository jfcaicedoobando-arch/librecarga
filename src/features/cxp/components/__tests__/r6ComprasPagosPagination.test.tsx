import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import type { PagoProveedorRow } from "@/features/compras/services/pagosGlobal";
import ComprasPagos from "@/features/compras/routes/ComprasPagos";

const mocks = vi.hoisted(() => ({ pagos: vi.fn() }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org-test", orgListo: true }) }));
vi.mock("@/features/compras/services/pagosGlobal", () => ({ listarPagosProveedorGlobal: mocks.pagos }));

function buildPagos(count: number): PagoProveedorRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `pago-${i + 1}`,
    proveedor_factura_id: `fac-${i + 1}`,
    factura_folio_interno: `FP-${String(i + 1).padStart(3, "0")}`,
    factura_folio_proveedor: null,
    proveedor_id: `prov-${i + 1}`,
    proveedor_nombre: `Proveedor ${String(i + 1).padStart(3, "0")}`,
    fecha_pago: "2026-10-15",
    monto: 100,
    moneda: "MXN",
    tipo_cambio_usd: null,
    metodo_pago: "Transferencia",
    es_ajuste: false,
    es_anticipo_aplicado: false,
    referencia: `REF-${i + 1}`,
    cuenta_bancaria_id: null,
    factura_total: 100,
  }));
}

function renderComprasPagos(searchParams = "?desde=2026-10-01&hasta=2026-10-31") {
  render(
    <MemoryRouter>
      <NuqsTestingAdapter hasMemory searchParams={searchParams}>
        <ComprasPagos />
      </NuqsTestingAdapter>
    </MemoryRouter>,
    { wrapper: createWrapper() },
  );
}

describe("ComprasPagos paginación cliente R6", () => {
  it("ComprasPagos oculta paginación con 50 o menos registros y pagina a partir de 51", async () => {
    mocks.pagos.mockResolvedValueOnce(buildPagos(50));
    renderComprasPagos();
    expect(await screen.findByText("Proveedor 001")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Siguiente/i })).not.toBeInTheDocument();
  });

  it("ComprasPagos muestra 50 por página y reinicia a página 1 al cambiar filtro o periodo", async () => {
    const all = buildPagos(55);
    mocks.pagos.mockImplementation(async ({ search, moneda }: { search?: string; moneda?: string }) =>
      all.filter((r) => (!search || r.proveedor_nombre?.includes(search)) && (!moneda || r.moneda === moneda)));
    renderComprasPagos();
    expect(await screen.findByText("Proveedor 001")).toBeInTheDocument();
    expect(screen.queryByText("Proveedor 051")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Siguiente/i }));
    expect(await screen.findByText("Proveedor 051")).toBeInTheDocument();
    expect(screen.queryByText("Proveedor 001")).not.toBeInTheDocument();

    const moneda = screen.getByRole("combobox", { name: "Moneda" });
    fireEvent.keyDown(moneda, { key: "ArrowDown" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "MXN" }), { key: "Enter" });
    await waitFor(() => expect(screen.getByText("Proveedor 001")).toBeInTheDocument());
    expect(screen.queryByText("Proveedor 051")).not.toBeInTheDocument();
  });
});
