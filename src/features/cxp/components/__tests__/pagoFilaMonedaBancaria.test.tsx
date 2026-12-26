import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { VinculoPdfMovimiento } from "@/features/tesoreria";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PagoFila, PagoTarjeta, type PagoRow } from "../DialogDetallePagosProveedor.fila";
import { PagosTable } from "../DialogDetallePagosProveedor.sections";

const { leerVinculosPdf, quitarApunte, movil } = vi.hoisted(() => ({
  leerVinculosPdf: vi.fn(),
  movil: vi.fn(() => true),
  quitarApunte: vi.fn(),
}));
vi.mock("@/features/tesoreria", () => ({
  useCuentasBancarias: () => ({ data: [] }),
  useVinculosPdfPorMovimiento: leerVinculosPdf,
}));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: movil }));

vi.mock("@/features/cxp/hooks/useConciliacionPagoCellController", () => ({
  useConciliacionPagoCellController: () => ({
    open: false, setOpen: vi.fn(), candidatos: { data: [], isLoading: false },
    vincular: { mutate: vi.fn(), isPending: false },
    desvincular: { mutate: quitarApunte, isPending: false },
  }),
}));

function pago(monedaPago: string, monedaBanco?: string | null): PagoRow {
  return {
    id: "pago-fixture", fecha_pago: "2026-10-03", metodo_pago: "Transferencia",
    monto: monedaPago === "MXN" ? 20 : 1, moneda: monedaPago,
    cuenta_bancaria_id: "cuenta-fixture",
    bbva_movimientos: [{
      id: "movimiento-fixture", fecha: "2026-10-03", concepto: null, referencia: null,
      cargo: monedaBanco === "MXN" ? "20" : "1", abono: 0, estado_conciliacion: "Conciliado",
      cuentas_bancarias: monedaBanco != null ? { moneda: monedaBanco } : monedaBanco,
    }],
  };
}

function celdas(registro: PagoRow) {
  render(<table><tbody><PagoFila pago={registro} canEdit={false} onEliminar={vi.fn()} /></tbody></table>);
  return within(screen.getByRole("row")).getAllByRole("cell");
}

describe("AUD42: moneda bancaria en la fila de un pago conciliado", () => {
  it.each([
    { monedaPago: "MXN", monedaBanco: "USD", cargo: "USD 1.00", monto: "MXN 20.00" },
    { monedaPago: "USD", monedaBanco: "MXN", cargo: "MXN 20.00", monto: "USD 1.00" },
    { monedaPago: "MXN", monedaBanco: "MXN", cargo: "MXN 20.00", monto: "MXN 20.00" },
    { monedaPago: "USD", monedaBanco: "USD", cargo: "USD 1.00", monto: "USD 1.00" },
  ])("pago $monedaPago y cuenta $monedaBanco conservan sus unidades", ({ monedaPago, monedaBanco, cargo, monto }) => {
    const columnas = celdas(pago(monedaPago, monedaBanco));
    expect(columnas[2]).toHaveTextContent(monto);
    expect(columnas[5]).toHaveTextContent("Registrado");
    expect(columnas[5]).toHaveTextContent(`03/10/2026 · ${cargo}`);
    expect(columnas[5]).not.toHaveTextContent(monedaBanco === "USD" ? "MXN" : "USD");
  });

  it("distingue el movimiento que procede del estado bancario", () => {
    const row = pago("MXN", "MXN");
    const mov = row.bbva_movimientos?.[0];
    if (!mov) throw new Error("Falta el movimiento de prueba");
    mov.origen = "estado_cuenta";
    mov.hash_dedupe = "bbva-v2-" + "a".repeat(40);
    expect(celdas(row)[5]).toHaveTextContent("Vinculado al banco");
  });

  it("no confunde un registro manual con evidencia bancaria", () => {
    const row = pago("MXN", "MXN");
    Object.assign(row.bbva_movimientos?.[0] ?? {}, { origen: "estado_cuenta", hash_dedupe: "manual-prueba" });
    expect(celdas(row)[5]).toHaveTextContent("Registrado");
  });

  it.each([null, undefined])("cuenta no disponible (%s) no inventa la moneda del pago", (monedaBanco) => {
    const columnas = celdas(pago("MXN", monedaBanco));
    expect(columnas[2]).toHaveTextContent("MXN 20.00");
    expect(columnas[5]).toHaveTextContent("03/10/2026 · 1.00");
    expect(columnas[5]).toHaveTextContent("Moneda bancaria no disponible");
    expect(columnas[5]).not.toHaveTextContent(/MXN|USD/);
  });
});

it.each([
  ["vinculado", "Vinculado al PDF"],
  ["parcial", "Vínculo parcial al PDF"],
] as const)("el vínculo %s prevalece sobre el origen automático y se puede abrir", (estado, etiqueta) => {
  const p = pago("MXN", "MXN");
  const movimiento = p.bbva_movimientos?.[0];
  if (!movimiento) throw new Error("Falta el apunte sintético");
  movimiento.origen = "sistema";
  const ruta = "/tesoreria/conciliacion?cuenta=prueba&mes=2026-10&linea=prueba";
  render(<MemoryRouter><ul><PagoTarjeta pago={p} canEdit pilotoBancario cuentaActual="BBVA · •7288 (MXN)"
    vinculosPdf={new Map([[movimiento.id, { estado, href: ruta }]])}
    onEditar={vi.fn()} onEliminar={vi.fn()} /></ul></MemoryRouter>);
  expect(screen.getByText(etiqueta)).toBeInTheDocument();
  expect(screen.getByText(/Cuenta actual.*7288/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ver evidencia bancaria" })).toHaveAttribute("href", ruta);
  expect(screen.queryByRole("button", { name: "Corregir cuenta o fecha" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Eliminar pago" })).toBeNull();
  expect(screen.getByText(/primero revisa el vínculo/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Quitar asociación al apunte" })).not.toBeInTheDocument();
});

it("muestra ausencia de vínculo sólo cuando la lectura del PDF está disponible", () => {
  const p = pago("MXN", "MXN");
  const movimiento = p.bbva_movimientos?.[0];
  if (!movimiento) throw new Error("Falta el apunte sintético");
  movimiento.origen = "sistema";
  const vista = (vinculosPdf?: ReadonlyMap<string, VinculoPdfMovimiento>) => <table><tbody><PagoFila pago={p} canEdit
    pilotoBancario vinculosPdf={vinculosPdf} onEliminar={vi.fn()} /></tbody></table>;
  const { rerender } = render(vista());
  expect(screen.getByText("Registrado")).toBeInTheDocument();
  rerender(vista(new Map<string, VinculoPdfMovimiento>()));
  expect(screen.getByText("Registrado · sin vínculo al PDF")).toBeInTheDocument();
});

it("consulta el estado por el apunte visible y lo presenta en la lista móvil", () => {
  const p = pago("MXN", "MXN");
  leerVinculosPdf.mockReturnValue({ data: new Map([["movimiento-fixture", { estado: "vinculado" }]]) });
  render(<PagosTable pagos={[p]} pilotoBancario canEdit isLoading={false} isError={false}
    retrying={false} onRetry={vi.fn()} onEliminarPago={vi.fn()} onEditarPago={vi.fn()} />);
  expect(leerVinculosPdf).toHaveBeenCalledWith(["movimiento-fixture"]);
  const lista = within(screen.getByRole("list", { name: "Pagos de la factura" }));
  expect(lista.getByText("Vinculado al PDF")).toBeVisible();
  expect(lista.queryByRole("button", { name: "Corregir cuenta o fecha" })).toBeNull();
  expect(lista.queryByRole("button", { name: "Eliminar pago" })).toBeNull();
  expect(lista.getByText(/primero revisa el vínculo/)).toBeVisible();
});

it.each([{ isFetching: true }, { isError: true }])("protege las acciones si falta verificar el vínculo %o", estado => {
  leerVinculosPdf.mockReturnValue(estado);
  render(<PagosTable pagos={[pago("MXN", "MXN")]} pilotoBancario canEdit isLoading={false} isError={false}
    retrying={false} onRetry={vi.fn()} onEliminarPago={vi.fn()} onEditarPago={vi.fn()} />);
  expect(screen.getByText(/Consultando evidencia|Actualiza el pago/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Corregir cuenta|Eliminar pago/ })).toBeNull();
});

it("se adapta al ancho del panel en escritorio y sólo muestra el tipo de cambio si aplica", () => {
  let cambiar = (_ancho: number) => {};
  const desconectar = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(efecto: (entradas: { contentRect: { width: number } }[]) => void) {
      cambiar = width => efecto([{ contentRect: { width } }]);
    }
    observe() {}
    disconnect = desconectar;
  });
  movil.mockReturnValue(false);
  leerVinculosPdf.mockReturnValue({ data: new Map() });
  try {
    const panel = (p: PagoRow) => <PagosTable pagos={[p]} pilotoBancario canEdit isLoading={false}
      isError={false} retrying={false} onRetry={vi.fn()} onEliminarPago={vi.fn()} onEditarPago={vi.fn()} />;
    const { unmount, rerender } = render(panel(pago("MXN", "MXN")));
    expect(screen.queryByText("TC Pago")).toBeNull();
    act(() => cambiar(664));
    expect(screen.getByRole("list", { name: "Pagos de la factura" })).toBeVisible();
    act(() => cambiar(1150));
    rerender(panel({ ...pago("USD", "MXN"), tipo_cambio_usd: 18 }));
    expect(screen.getByText("18.0000")).toBeVisible();
    unmount();
    expect(desconectar).toHaveBeenCalled();
  } finally {
    movil.mockReturnValue(true);
    vi.unstubAllGlobals();
  }
});

it("solicita confirmación antes de quitar la relación al apunte legado", async () => {
  const p = pago("MXN", "MXN");
  const movimiento = p.bbva_movimientos?.[0];
  if (!movimiento) throw new Error("Falta el apunte sintético");
  movimiento.referencia = "SPEI-42";
  quitarApunte.mockClear().mockImplementationOnce((_id, opciones: { onSuccess: () => void }) => opciones.onSuccess());
  render(<table><tbody><PagoFila pago={p} canEdit onEliminar={vi.fn()} /></tbody></table>);

  const ref = screen.getByText("SPEI-42");
  expect(ref).toBeVisible();
  expect(ref.className).toContain("font-mono");
  expect(ref.parentElement).toHaveTextContent("Ref. SPEI-42");
  const abrir = () => fireEvent.click(screen.getByRole("button", { name: "Quitar asociación al apunte" }));
  abrir();
  let confirmacion = within(screen.getByRole("alertdialog"));
  expect(confirmacion.getByText("El apunte volverá a Pendiente y el pago seguirá registrado.")).toBeVisible();
  expect(quitarApunte).not.toHaveBeenCalled();
  fireEvent.click(confirmacion.getByRole("button", { name: "Cancelar" }));
  expect(quitarApunte).not.toHaveBeenCalled();

  abrir();
  confirmacion = within(screen.getByRole("alertdialog"));
  fireEvent.click(confirmacion.getByRole("button", { name: "Quitar asociación" }));
  expect(quitarApunte).toHaveBeenCalledOnce();
  expect(quitarApunte).toHaveBeenCalledWith(movimiento.id, { onSuccess: expect.any(Function) });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});
