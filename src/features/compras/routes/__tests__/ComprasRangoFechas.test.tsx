import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { formatCurrency } from "@/lib/formatters";
import type { NotaCreditoRow } from "@/features/compras/services/notasCreditoGlobal";
import type { PagoProveedorRow } from "@/features/compras/services/pagosGlobal";
import ComprasNotasCredito from "../ComprasNotasCredito";
import ComprasPagos from "../ComprasPagos";

const mocks = vi.hoisted(() => ({ pagos: vi.fn(), notas: vi.fn(), descargar: vi.fn() }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org-test", orgListo: true }) }));
vi.mock("@/features/compras/services/pagosGlobal", () => ({ listarPagosProveedorGlobal: mocks.pagos }));
vi.mock("@/features/compras/services/notasCreditoGlobal", () => ({ listarNotasCreditoGlobal: mocks.notas }));
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: mocks.descargar }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));

const factura = {
  proveedor_factura_id: "factura-1", factura_folio_interno: "FP-1", factura_folio_proveedor: null,
  proveedor_id: "proveedor-1", proveedor_nombre: "Proveedor demo",
};

const pago: PagoProveedorRow = {
  ...factura, id: "pago-1", fecha_pago: "2026-10-20", monto: 50, moneda: "MXN", tipo_cambio_usd: null,
  metodo_pago: "Transferencia", es_ajuste: false, es_anticipo_aplicado: false, referencia: "REF-1", cuenta_bancaria_id: null, factura_total: 100,
};

const nota: NotaCreditoRow = {
  ...factura, id: "nota-1", fecha: "2026-10-20", monto: 20, moneda: "MXN", folio_nc: "NC-1", motivo: "Descuento",
  estado: "Aplicada", tipo_cambio: null, factura_moneda: "MXN", factura_tipo_cambio: null,
  monto_en_moneda_factura: 20, descripcion: null,
};

describe("Filtro Desde/Hasta de Compras", () => {
  it.each([
    { nombre: "Pagos", Page: ComprasPagos, fetch: mocks.pagos, row: pago },
    { nombre: "Notas de crédito", Page: ComprasNotasCredito, fetch: mocks.notas, row: nota },
  ])("$nombre bloquea consulta y CSV hasta corregir el rango", async ({ Page, fetch, row }) => {
    vi.clearAllMocks();
    fetch.mockResolvedValue([row]);
    render(
      <MemoryRouter>
        <NuqsTestingAdapter hasMemory searchParams="?desde=2026-10-20&hasta=2026-10-10">
          <Page />
        </NuqsTestingAdapter>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    );

    const hasta = screen.getByRole("textbox", { name: "Hasta" });
    const exportar = screen.getByRole("button", { name: "Exportar CSV" });
    expect(screen.getByRole("textbox", { name: "Desde" })).toHaveValue("20/10/2026");
    expect(hasta).toHaveValue("10/10/2026");
    expect(hasta).toHaveAccessibleDescription("La fecha Desde no puede ser posterior a Hasta.");
    expect(hasta).toHaveAttribute("aria-invalid", "true");
    expect(exportar).toBeDisabled();
    fireEvent.click(exportar);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.descargar).not.toHaveBeenCalled();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    fireEvent.change(hasta, { target: { value: "20/10/2026" } });
    fireEvent.blur(hasta);

    expect(await screen.findByText("Proveedor demo")).toBeInTheDocument();
    expect(hasta).not.toHaveAttribute("aria-invalid");
    expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ desde: "2026-10-20", hasta: "2026-10-20" }), "org-test");
    expect(exportar).toBeEnabled();
    fireEvent.click(exportar);
    expect(mocks.descargar).toHaveBeenCalledOnce();
  });
});

describe("Moneda de los listados globales de Compras", () => {
  it.each([
    {
      nombre: "Pagos", Page: ComprasPagos, fetch: mocks.pagos, label: "Total pagado EUR",
      rows: [pago, { ...pago, id: "pago-2", moneda: "EUR", monto: 13 }, { ...pago, id: "pago-3", moneda: "EUR", monto: 17 },
        { ...pago, id: "pago-ajuste", moneda: "EUR", monto: 900, es_ajuste: true }],
    },
    {
      nombre: "Notas de crédito", Page: ComprasNotasCredito, fetch: mocks.notas, label: "Aplicadas EUR",
      rows: [nota, { ...nota, id: "nota-2", moneda: "EUR", monto: 13 }, { ...nota, id: "nota-3", moneda: "EUR", monto: 17 },
        { ...nota, id: "nota-borrador", moneda: "EUR", monto: 900, estado: "Borrador" }],
    },
  ])("$nombre: suma sólo EUR aplicados y acepta el filtro EUR en la URL", async ({ Page, fetch, label, rows }) => {
    vi.clearAllMocks();
    fetch.mockImplementation(async ({ moneda }: { moneda?: string }) =>
      moneda ? rows.filter((row) => row.moneda === moneda) : rows);
    const onUrlUpdate = vi.fn();
    render(
      <MemoryRouter>
        <NuqsTestingAdapter hasMemory searchParams="?desde=2026-10-01&hasta=2026-10-31" onUrlUpdate={onUrlUpdate}>
          <Page />
        </NuqsTestingAdapter>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    );

    expect(await screen.findByText(formatCurrency(30, "EUR"))).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ moneda: undefined }), "org-test");

    const moneda = screen.getByRole("combobox", { name: "Moneda" });
    fireEvent.keyDown(moneda, { key: "ArrowDown" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "EUR" }), { key: "Enter" });
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.objectContaining({ moneda: "EUR" }), "org-test"));
    expect(moneda).toHaveTextContent("EUR");
    expect(onUrlUpdate).toHaveBeenCalledWith(expect.objectContaining({ queryString: expect.stringContaining("moneda=EUR") }));
    expect(await screen.findByText(formatCurrency(30, "EUR"))).toBeInTheDocument();
  });
});

describe("Resumen y métodos de Compras Pagos", () => {
  function mostrarPagos(searchParams: string) {
    render(
      <MemoryRouter>
        <NuqsTestingAdapter hasMemory searchParams={searchParams}>
          <ComprasPagos />
        </NuqsTestingAdapter>
      </MemoryRouter>,
      { wrapper: createWrapper() },
    );
  }

  it("reserva el cero para la respuesta vacía después de reintentar", async () => {
    mocks.pagos.mockRejectedValueOnce(new Error("error de lectura")).mockResolvedValueOnce([]);
    mostrarPagos("");
    expect(screen.getByText("Total pagado EUR")).toBeVisible();
    expect(screen.queryByText(formatCurrency(0, "EUR"))).not.toBeInTheDocument();
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    expect(screen.getAllByText("No disponible")).toHaveLength(4);
    fireEvent.click(retry);
    expect(await screen.findByText(formatCurrency(0, "EUR"))).toBeVisible();
  });

  it("obtiene los otros métodos con los mismos filtros y conserva el seleccionado aunque falte en el resultado", async () => {
    vi.clearAllMocks();
    const cheque = { ...pago, id: "pago-cheque", moneda: "EUR", metodo_pago: "Cheque" };
    mocks.pagos.mockImplementation(async ({ metodoPago }) => metodoPago === "Cheque" || !metodoPago ? [cheque] : []);
    mostrarPagos("?desde=2026-10-01&hasta=2026-10-31&moneda=EUR&metodo=Transferencia&q=Proveedor");
    const metodo = screen.getByRole("combobox", { name: "Método de pago" });
    expect(metodo).toHaveTextContent("Transferencia");
    const alcance = { moneda: "EUR", desde: "2026-10-01", hasta: "2026-10-31", search: "Proveedor" };
    await waitFor(() => expect(mocks.pagos).toHaveBeenCalledWith(alcance, "org-test"));
    expect(mocks.pagos).toHaveBeenCalledWith({ ...alcance, metodoPago: "Transferencia" }, "org-test");
    fireEvent.keyDown(metodo, { key: "ArrowDown" });
    fireEvent.keyDown(await screen.findByRole("option", { name: "Cheque" }), { key: "Enter" });
    expect(await screen.findByText("Proveedor demo")).toBeVisible();
    expect(mocks.pagos).toHaveBeenLastCalledWith({ ...alcance, metodoPago: "Cheque" }, "org-test");
    expect(mocks.pagos.mock.calls.filter(([filtros]) => !filtros.metodoPago)).toHaveLength(1);
  });
});
