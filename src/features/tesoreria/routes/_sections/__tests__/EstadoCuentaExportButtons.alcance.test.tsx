import type { ReactElement, ComponentProps } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoCuentaBancarioDocument } from "@/pdf/documents/EstadoCuentaBancarioDocument";
import type { EstadoCuentaBancario, MovimientoEstadoCuenta } from "@/features/tesoreria/domain/estadoCuenta";
import { FILTROS_LIBRO_PAGOS_INICIALES, totalesLibroPagos, type PagoLibro } from "@/features/tesoreria/domain/libroPagos";
import { LibroPagosExportButtons } from "../LibroPagosExportButtons";
import { EstadoCuentaExportButtons } from "../EstadoCuentaExportButtons";

const mocks = vi.hoisted(() => ({
  csv: vi.fn(), pdf: vi.fn().mockResolvedValue(undefined), error: vi.fn(), org: "A",
  emisor: vi.fn().mockResolvedValue({ organizacionNombre: "Comercial A" }),
}));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => {
    const org = mocks.org;
    return { assertCurrent: () => { if (org !== mocks.org) throw new Error("Cambio de organización"); } };
  },
}));
beforeEach(() => { vi.clearAllMocks(); mocks.org = "A"; });
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: mocks.csv }));
vi.mock("@/pdf/render/descargarPdf", () => ({ descargarPdf: mocks.pdf }));
vi.mock("@/pdf/emisor", () => ({ cargarEmisorEntidad: mocks.emisor, cargarEmisorReporte: mocks.emisor }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: mocks.error }));

const movimiento: MovimientoEstadoCuenta = { id: "A1", fecha: "2026-09-30", concepto: "Cobro A1", referencia: "A1", cargo: 0, abono: 116, estado_conciliacion: "Pendiente", saldo_corrido: 1016, pago_factura_id: null, pago_proveedor_id: null, anticipo_proveedor_id: null, pago_proveedor_lote_id: null };
const estado: EstadoCuentaBancario = { cuenta_id: "fixture", alias: "Cuenta sintética", banco: "Banco", moneda: "MXN", desde: "2026-09-01", desde_solicitado: "2026-09-01", cobertura_historica: "completa", hasta: "2026-09-30", saldo_inicial: 1000, total_entradas: 116, total_salidas: 100, saldo_final: 1016, fecha_saldo_inicial: null, movimientos_previos_corte: 0, movimientos: [{ ...movimiento, id: "FP", cargo: 100, abono: 0, saldo_corrido: 900 }, movimiento] };

describe("Descarga PDF - estado de cuenta filtrado", () => {
  it("advierte el alcance y distingue el nombre del CSV filtrado", () => {
    render(<EstadoCuentaExportButtons estado={estado} movimientos={[movimiento]} filtros={{ texto: "A1", tipo: "entradas" }} />);
    expect(screen.getByText("Exportar movimientos filtrados (1)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    expect(mocks.csv).toHaveBeenCalledWith(expect.any(Blob), "estado-cuenta-cuenta-sintetica-2026-09-01-2026-09-30-filtrado.csv");
  });
  it("entrega al documento filtro, ambos ámbitos y sólo los movimientos visibles", async () => {
    render(<EstadoCuentaExportButtons estado={estado} movimientos={[movimiento]} filtros={{ texto: "A1", tipo: "entradas" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    const [documento, nombre] = mocks.pdf.mock.calls[0] as [ReactElement<ComponentProps<typeof EstadoCuentaBancarioDocument>>, string];
    expect(nombre).toBe("estado-cuenta-cuenta-sintetica-2026-09-01-2026-09-30.pdf");
    expect(documento.props.filas).toHaveLength(1);
    expect(mocks.emisor).toHaveBeenCalledWith("cuentas_bancarias", "fixture");
    expect(documento.props.emisor?.organizacionNombre).toBe("Comercial A");
    expect(documento.props.resumen).toMatchObject({ salidas: "MXN 100.00", saldoFinal: "MXN 1,016.00" });
    expect(documento.props.alcance).toMatchObject({ filtro: "Búsqueda: A1 | Tipo: entradas", movimientosVisibles: 1, movimientosPeriodo: 2, salidas: "MXN 0.00" });
  });
});

const pagos: PagoLibro[] = [{
  id: "p1", tipo: "cobro", fecha: movimiento.fecha, contraparte: "Mérida", contraparte_id: null,
  documento_id: "d", documento_folio: "A1", moneda: "USD", monto: 10, tipo_cambio: null, monto_mxn: null,
  metodo_pago: null, referencia: null, cuenta_bancaria_id: null, cuenta_alias: null, cuenta_banco: null,
  notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: null, folio_rep: null,
  es_ajuste: false, es_anticipo_aplicado: false, lote_id: null, conciliado: false, movimiento_id: null, created_at: null,
}];

describe.each([
  ["ESTADO_CUENTA", <EstadoCuentaExportButtons estado={estado} movimientos={[movimiento]} filtros={{ texto: "", tipo: "todos" }} />],
  ["LIBRO_PAGOS", <LibroPagosExportButtons pagos={pagos} rango={estado} totales={totalesLibroPagos(pagos)}
    organizationId="A" filtros={FILTROS_LIBRO_PAGOS_INICIALES} totalPeriodo={1} />],
] as const)("Exportaciones de %s", (informe, controles) => {
  it("descarga CSV con BOM y permite exportar PDF", async () => {
    render(controles);
    fireEvent.click(screen.getByRole("button", { name: "CSV" }));
    const [blob, nombre] = mocks.csv.mock.calls[0];
    expect(nombre).toMatch(/\.csv$/);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const lector = new FileReader();
      lector.onload = () => lector.result instanceof ArrayBuffer && resolve(lector.result);
      lector.onerror = () => reject(lector.error);
      lector.readAsArrayBuffer(blob);
    });
    expect([...new Uint8Array(buffer, 0, 3)]).toEqual([239, 187, 191]);
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await act(() => vi.dynamicImportSettled());
    expect(mocks.pdf).toHaveBeenCalledWith(expect.anything(), expect.stringMatching(/\.pdf$/));
  });

  it("interrumpe la descarga si cambia la organización mientras se obtiene el emisor", async () => {
    render(controles);
    fireEvent.click(screen.getByRole("button", { name: "Exportar PDF" }));
    expect(mocks.emisor).toHaveBeenCalledOnce();
    expect(screen.getByText("Generando…").closest("button")).toBeDisabled();
    mocks.org = "B";
    await act(() => vi.dynamicImportSettled());
    expect(mocks.error).toHaveBeenCalledWith(undefined, expect.objectContaining({
      method: informe + "_PDF", error: new Error("Cambio de organización"),
    }));
    expect(mocks.pdf).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeEnabled();
  });
});
