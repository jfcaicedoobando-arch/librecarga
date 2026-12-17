import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { FILTROS_LIBRO_PAGOS_INICIALES, type FiltrosLibroPagos, type PagoLibro } from "../../domain/libroPagos";

const state = vi.hoisted(() => ({
  pagos: [] as PagoLibro[], sheet: vi.fn(() => null), actualizarFiltros: vi.fn(), filtros: null as FiltrosLibroPagos | null,
  descargarPdf: vi.fn<(documento: ReactElement, nombre: string) => Promise<void>>(),
}));
vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn(), useIsMobile: () => true }));
vi.mock("@/features/tesoreria/hooks", () => ({
  useCuentasBancarias: () => ({ data: [{ id: "tesoreria-qa", alias: "Operativa", banco: "Banco QA", moneda: "MXN" }] }),
}));
vi.mock("@/features/tesoreria/hooks/useLibroPagos", () => ({
  useLibroPagos: () => ({ data: { pagos: state.pagos }, organizationId: "org-qa", isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/tesoreria/hooks/useFiltrosLibroPagosUrl", () => ({
  useFiltrosLibroPagosUrl: () => ({ rango: { desde: "2026-10-01", hasta: "2026-10-07" },
    filtros: state.filtros ?? FILTROS_LIBRO_PAGOS_INICIALES, setRango: vi.fn(), actualizarFiltros: state.actualizarFiltros }),
}));
vi.mock("@/features/tesoreria/components/DetallePagoSheet", () => ({ DetallePagoSheet: state.sheet }));
vi.mock("../_sections/LibroPagosToolbar", () => ({ LibroPagosToolbar: () => null }));
vi.mock("@/pdf/emisor", () => ({ cargarEmisorReporte: async () => undefined }));
vi.mock("@/pdf/render/descargarPdf", () => ({ descargarPdf: state.descargarPdf }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));

import TesoreriaPagos from "../TesoreriaPagos";

const base: PagoLibro = {
  id: "ajuste", tipo: "pago", fecha: "2026-10-06", contraparte: "Proveedor ajuste", contraparte_id: null,
  documento_id: null, documento_folio: "FP-AJUSTE", moneda: "MXN", monto: 1, tipo_cambio: null, monto_mxn: 1,
  metodo_pago: "Ajuste", referencia: null, cuenta_bancaria_id: null, cuenta_alias: null, cuenta_banco: null,
  notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: null, folio_rep: null,
  es_ajuste: true, es_anticipo_aplicado: false, lote_id: null, conciliado: false, movimiento_id: null, created_at: null,
};

describe("AUD99/121 · pantalla de pagos en móvil", () => {
  beforeEach(() => {
    state.sheet.mockClear();
    state.descargarPdf.mockReset();
    state.filtros = null;
    state.pagos = [base, { ...base, id: "ordinario", contraparte: "Proveedor pago", documento_folio: "FP-PAGO",
      es_ajuste: false, metodo_pago: "03", referencia: "Cierre sin pago: condonacion", monto: 116, monto_mxn: 116 }];
  });

  it.each([
    { tipo: "Ajuste no monetario", contraparte: "Proveedor ajuste", id: "ajuste",
      etiquetaMonto: "Importe ajustado", monto: "MXN 1.00", referencia: "FP-AJUSTE" },
    { tipo: "Pago a proveedor", contraparte: "Proveedor pago", id: "ordinario",
      etiquetaMonto: "Monto", monto: "MXN 116.00", referencia: "Cierre sin pago: condonacion" },
  ])("$tipo tiene nombre accesible correcto y abre el mismo registro", ({ tipo, contraparte, id, etiquetaMonto, monto, referencia }) => {
    render(<MemoryRouter><TesoreriaPagos /></MemoryRouter>);
    const row = screen.getByRole("button", { name: `Ver detalle: ${tipo} · ${contraparte} · ${referencia}` });
    expect(within(row).getByText(tipo)).toBeVisible();
    expect(within(row).getByText(etiquetaMonto)).toBeVisible();
    expect(within(row).getByText(monto)).toBeVisible();
    if (id === "ajuste") {
      expect(within(row).queryByText("Pago", { exact: true })).not.toBeInTheDocument();
      expect(within(row).queryByText("Pago a proveedor")).not.toBeInTheDocument();
    }
    fireEvent.click(row);
    expect(state.sheet).toHaveBeenLastCalledWith(expect.objectContaining({ ref_pago: { tipo: "pago", id } }), undefined);
    expect(state.pagos.map((p) => p.monto)).toEqual([1, 116]);
  });

  it("ofrece limpiar sólo cuando recupera pagos en la misma pestaña", () => {
    const baseFiltros = { ...FILTROS_LIBRO_PAGOS_INICIALES, vista: "realizados" as const };
    state.filtros = { ...baseFiltros, texto: "búsqueda sin coincidencias" };
    const { rerender } = render(<MemoryRouter><TesoreriaPagos /></MemoryRouter>);
    expect(screen.getByText("0 de 2 pagos del periodo")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(state.actualizarFiltros).toHaveBeenLastCalledWith(baseFiltros);

    state.filtros = { ...state.filtros, vista: "recibidos" };
    rerender(<MemoryRouter><TesoreriaPagos /></MemoryRouter>);
    expect(screen.getByText("No hay pagos registrados para este periodo y vista.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument();
  });

  it("distingue por referencia dos pagos a la misma contraparte", () => {
    const pago = state.pagos[1];
    state.pagos = [
      { ...pago, id: "pago-1", referencia: "Transferencia 1" },
      { ...pago, id: "pago-2", referencia: "Transferencia 2" },
    ];
    render(<MemoryRouter><TesoreriaPagos /></MemoryRouter>);
    expect(screen.getByRole("button", { name: /Proveedor pago · Transferencia 1/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Proveedor pago · Transferencia 2/ }));
    expect(state.sheet).toHaveBeenLastCalledWith(expect.objectContaining({ ref_pago: { tipo: "pago", id: "pago-2" } }), undefined);
  });

  it("exporta el alcance del filtro, sólo las filas visibles y sus mismos totales", async () => {
    state.pagos[1] = { ...state.pagos[1], cuenta_bancaria_id: "tesoreria-qa" };
    state.filtros = { ...FILTROS_LIBRO_PAGOS_INICIALES, vista: "realizados", cuentaId: "tesoreria-qa",
      moneda: "MXN", metodo: "Transferencia", conciliacion: "pendientes", texto: "  condonacion  " };
    render(<MemoryRouter><TesoreriaPagos /></MemoryRouter>);
    expect(screen.getByText("1 de 2 pagos del periodo")).toBeVisible();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
      await vi.dynamicImportSettled();
    });
    expect(state.descargarPdf).toHaveBeenCalledOnce();
    const [documento, archivo] = state.descargarPdf.mock.calls[0];
    expect(archivo).toBe("pagos-2026-10-01-2026-10-07.pdf");
    const { container } = render(documento);
    expect(container).toHaveTextContent("1 de 2 pagos del periodo");
    expect(container).toHaveTextContent("Vista: Realizados · Cuenta bancaria: Operativa — Banco QA (MXN)");
    expect(container).toHaveTextContent("Moneda: MXN · Medio de pago: Transferencia · Conciliación: Pendientes · Búsqueda: condonacion");
    expect(container).toHaveTextContent("FP-PAGO");
    expect(container).not.toHaveTextContent("FP-AJUSTE");
    expect(container).toHaveTextContent(/Total pagado \(MXN\):\s*MXN 116\.00/);
  });
});
