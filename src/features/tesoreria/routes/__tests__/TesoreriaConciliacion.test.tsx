/**
 * Cubre el reemplazo de la tabla plana por VirtualDataTable (P3 perf plan,
 * TesoreriaConciliacion.tsx). Referencia de aserciones de virtualización:
 * DataTable.virtual.test.tsx. Fijamos el rectángulo de la tabla para que
 * jsdom también pueda renderizar las filas.
 *
 * El Select de cuenta (Radix) se mockea por un <select> nativo sólo en este
 * test, para poder disparar `onValueChange` con fireEvent sin userEvent
 * (patrón ya usado en otros tests de la suite ante el mismo limitante, ver
 * CerrarFacturaSinPagoDialog.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { BrowserRouter, MemoryRouter } from "react-router";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import type { useVirtualizer } from "@tanstack/react-virtual";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@tanstack/react-virtual", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-virtual")>();
  return {
    ...actual,
    useVirtualizer: (options: Parameters<typeof useVirtualizer>[0]) => actual.useVirtualizer({
      ...options,
      observeElementRect: (_instance, onChange) => { onChange({ width: 800, height: 400 }); },
    }),
  };
});

const { useMobile } = vi.hoisted(() => ({ useMobile: vi.fn(() => false) }));
const { verificarEmpresa } = vi.hoisted(() => ({ verificarEmpresa: vi.fn<(intento: number) => boolean | null>() }));
vi.mock("@/hooks/shared/usePilotoBancario", () => ({ usePilotoBancario: verificarEmpresa }));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: useMobile }));

const mockUseCuentasBancarias = vi.fn();
const mockUseConciliacionResumen = vi.fn();
const mockUseMovimientos = vi.fn();
const mockUseImportarMovimientos = vi.fn();
const mockUseConciliarPago = vi.fn();
const mockRegistrarManual = vi.fn();

vi.mock("@/features/tesoreria/hooks", () => ({
  useCuentasBancarias: () => mockUseCuentasBancarias(),
  useSaldosCuentas: () => ({ data: [], isLoading: false }),
  useMovimientos: (filtros: unknown) => mockUseMovimientos(filtros),
  useImportarMovimientos: () => mockUseImportarMovimientos(),
  useConciliarPago: () => mockUseConciliarPago(),
  useRegistrarMovimientoManual: () => ({ mutate: mockRegistrarManual, isPending: false }),
  useConciliacionResumen: (...args: unknown[]) => mockUseConciliacionResumen(...args),
}));

vi.mock("@/features/tesoreria/components/PanelConciliacionMovimiento", () => ({
  PanelConciliacionMovimiento: ({ movimiento, moneda }: { movimiento: { id: string } | null; moneda: string }) => (
    <div data-testid="panel-conciliacion">{movimiento ? `${movimiento.id} ${moneda}` : "sin-seleccion"}</div>
  ),
}));

vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canCapturarMovimientoBancario: true }),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: { children: ReactNode; value: string; onValueChange: (v: string) => void }) => (
    <select data-testid="mock-select" value={value} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => <option value={value}>{children}</option>,
}));

import TesoreriaConciliacion from "../TesoreriaConciliacion";

const cuenta = { id: "cta-1", banco: "BBVA", alias: "Principal", moneda: "MXN" };
const cuentaUsd = { id: "cta-2", banco: "BBVA", alias: "Cuenta USD", moneda: "USD" };

const movimientos = [
  { id: "m-1", cuenta_bancaria_id: cuenta.id, fecha: "2026-01-01", concepto: "Pago cliente A", cargo: 0, abono: 1000, estado_conciliacion: "Pendiente" },
  { id: "m-2", cuenta_bancaria_id: cuenta.id, fecha: "2026-01-02", concepto: "Comisión bancaria", cargo: 50, abono: 0, estado_conciliacion: "Conciliado" },
];

function prepararDosCuentas() {
  mockUseCuentasBancarias.mockReturnValue({ data: [cuenta, cuentaUsd] });
  mockUseMovimientos.mockImplementation((filtros) => ({
    data: filtros?.cuenta_bancaria_id === cuentaUsd.id
      ? [{ ...movimientos[0], id: "m-usd", cuenta_bancaria_id: cuentaUsd.id, concepto: "Pago en USD" }]
      : movimientos,
    isLoading: false,
  }));
}

function renderPage() {
  // v13.777.7 — la página lee el filtro `estado` de la URL con nuqs
  // (`useFiltroUrl`), así que necesita el adapter de pruebas además del router.
  return render(
    <NuqsTestingAdapter>
      <MemoryRouter>
        <TooltipProvider><TesoreriaConciliacion /></TooltipProvider>
      </MemoryRouter>
    </NuqsTestingAdapter>,
  );
}


function seleccionarCuenta() {
  const [selectCuenta] = screen.getAllByTestId("mock-select");
  fireEvent.change(selectCuenta, { target: { value: "cta-1" } });
}

describe("TesoreriaConciliacion — VirtualDataTable (P3)", () => {
  beforeEach(() => {
    useMobile.mockReturnValue(false);
    verificarEmpresa.mockReturnValue(false);
    mockUseCuentasBancarias.mockReturnValue({ data: [cuenta] });
    mockUseMovimientos.mockReturnValue({ data: movimientos, isLoading: false });
    mockUseImportarMovimientos.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mockUseConciliarPago.mockReturnValue({ mutateAsync: vi.fn() });
    mockRegistrarManual.mockReset();
    mockUseConciliacionResumen.mockReturnValue({
      data: {
        total_movimientos: 2, pendientes: 1, conciliados: 1, ignorados: 0,
        cargos_pendientes: 0, abonos_pendientes: 0,
      },
      isLoading: false,
    });
  });

  it("espera la verificación de la empresa y reintenta sin importar ni cambiar la cuenta", () => {
    const mutateAsync = vi.fn();
    mockUseImportarMovimientos.mockReturnValue({ mutateAsync, isPending: false });
    verificarEmpresa.mockImplementation((intento) => intento === 0 ? null : false);
    renderPage();
    seleccionarCuenta();
    const importar = () => screen.queryByRole("button", { name: "Importar XLSX/CSV" });
    expect(importar()).toBeNull();
    expect(screen.queryByRole("button", { name: /Conciliar coincidencias únicas/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Volver a verificar empresa" }));
    expect(verificarEmpresa).toHaveBeenLastCalledWith(1);
    expect(importar()).toBeEnabled();
    expect(screen.getAllByTestId("mock-select")[0]).toHaveValue(cuenta.id);
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("abre y cierra el detalle móvil y devuelve el foco al movimiento", async () => {
    useMobile.mockReturnValue(true);
    renderPage();
    seleccionarCuenta();
    const boton = screen.getAllByRole("button", { name: "Ver movimiento" })[0];
    fireEvent.click(boton);
    const panel = screen.getByRole("dialog", { name: "Detalle del movimiento" });
    expect(within(panel).getByTestId("panel-conciliacion")).toHaveTextContent("m-1 MXN");
    fireEvent.keyDown(panel, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Detalle del movimiento" })).not.toBeInTheDocument();
    await waitFor(() => expect(boton).toHaveFocus());
  });

  it.each([false, true])("distingue el registro del sistema del vínculo bancario en móvil=%s", mobile => {
    useMobile.mockReturnValue(mobile);
    mockUseCuentasBancarias.mockReturnValue({ data: [{ ...cuenta, numero_cuenta: "1234567012" }] });
    mockUseMovimientos.mockReturnValue({ isLoading: false, data: [
      { ...movimientos[0], origen: "sistema", estado_conciliacion: "Conciliado" },
      { ...movimientos[1], origen: "estado_cuenta", hash_dedupe: "b".repeat(40) },
    ] });
    renderPage();
    seleccionarCuenta();
    expect(screen.getByRole("option", { name: "Principal — BBVA · •7012 (MXN)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Registrados o vinculados" })).toHaveValue("Conciliado");
    expect(document.body).not.toHaveTextContent("1234567012");
    expect(screen.getByText("Registrado").closest("[data-domain]")).toHaveAttribute("data-domain", "conciliacion");
    expect(screen.getByText("Vinculado al banco").closest("[data-domain]")).toHaveAttribute("data-domain", "conciliacion");
  });

  it("sin cuenta seleccionada no monta la tabla virtualizada", () => {
    renderPage();
    expect(screen.getByText(/Selecciona una cuenta para empezar a conciliar/)).toBeInTheDocument();
    expect(screen.queryByText("Concepto")).not.toBeInTheDocument();
  });

  it("protege captura e importación al abrir una cuenta inactiva desde un enlace guardado", () => {
    render(<NuqsTestingAdapter searchParams="?cuenta=cuenta-inactiva"><MemoryRouter>
      <TooltipProvider><TesoreriaConciliacion /></TooltipProvider>
    </MemoryRouter></NuqsTestingAdapter>);

    expect(screen.getByText("Esta cuenta ya no está disponible. Selecciona otra.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Movimiento manual" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Importar XLSX/CSV" })).toBeDisabled();
    expect(mockUseConciliacionResumen).toHaveBeenLastCalledWith(null);
    expect(mockUseMovimientos).toHaveBeenLastCalledWith(null);
  });

  it("permite reintentar solo el resumen fallido y conserva la tabla de movimientos", () => {
    const refetch = vi.fn();
    mockUseConciliacionResumen.mockReturnValue({ isLoading: false, isError: true, refetch });
    renderPage();
    seleccionarCuenta();

    expect(screen.getByText("No se pudo consultar el resumen")).toBeInTheDocument();
    expect(screen.getByText("Pago cliente A")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("con cuenta seleccionada renderiza los headers de VirtualDataTable y el contador", () => {
    renderPage();
    seleccionarCuenta();

    expect(screen.getByText("Fecha")).toBeInTheDocument();
    expect(screen.getByText("Concepto")).toBeInTheDocument();
    expect(screen.getByText("Cargo")).toBeInTheDocument();
    expect(screen.getByText("Abono")).toBeInTheDocument();
    expect(screen.getByText("Estado")).toBeInTheDocument();
    expect(screen.getByText(/2 movimientos · Principal/)).toBeInTheDocument();
  });

  it("reusa la llave del cargo si solo cambia la referencia tras un guardado incierto", () => {
    renderPage();
    seleccionarCuenta();
    const abrir = screen.getByRole("button", { name: "Movimiento manual" });
    const llenar = (referencia: string) => {
      fireEvent.click(abrir);
      const dialogo = within(screen.getByRole("dialog", { name: "Registrar movimiento manual" }));
      fireEvent.change(dialogo.getByRole("textbox", { name: /Fecha/ }), { target: { value: "10/09/2026" } });
      fireEvent.change(dialogo.getByRole("textbox", { name: /Concepto/ }), { target: { value: "Comisión" } });
      fireEvent.change(dialogo.getByRole("textbox", { name: /Importe/ }), { target: { value: "4.25" } });
      const campoReferencia = dialogo.getByRole("textbox", { name: "Referencia" });
      fireEvent.change(campoReferencia, { target: { value: referencia } });
      return { campoReferencia, guardar: dialogo.getByRole("button", { name: "Guardar" }) };
    };

    const { campoReferencia, guardar } = llenar("Original");
    // El primer guardado quedó incierto, por lo que no se ejecuta onSuccess.
    fireEvent.click(guardar);
    const primerEnvio = mockRegistrarManual.mock.calls[0][0];
    expect(primerEnvio).toMatchObject({ referencia: "Original", cargo: 4.25 });

    mockRegistrarManual.mockImplementationOnce((_payload, opciones) => opciones.onSuccess());
    fireEvent.change(campoReferencia, { target: { value: "Editada" } });
    fireEvent.click(guardar);
    expect(mockRegistrarManual.mock.lastCall?.[0]).toEqual({ ...primerEnvio, referencia: "Editada" });
    expect(screen.queryByRole("dialog", { name: "Registrar movimiento manual" })).not.toBeInTheDocument();

    fireEvent.click(llenar("Otro cargo").guardar);
    expect(mockRegistrarManual.mock.lastCall?.[0].claveIdempotencia).not.toBe(primerEnvio.claveIdempotencia);
  });

  it("el panel de conciliación arranca sin selección (setSel sigue disponible como onRowClick)", () => {
    renderPage();
    seleccionarCuenta();
    expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("sin-seleccion");
  });

  it("muestra empty state de VirtualDataTable cuando no hay movimientos", () => {
    mockUseMovimientos.mockReturnValue({ data: [], isLoading: false });
    renderPage();
    seleccionarCuenta();
    expect(screen.getByText("No hay movimientos en el auxiliar con el filtro «Pendientes».")).toBeInTheDocument();
  });

  it("borra la selección al cambiar de cuenta y muestra sólo la moneda del movimiento elegido", async () => {
    prepararDosCuentas();
    renderPage();
    seleccionarCuenta();
    fireEvent.click(await screen.findByText("Pago cliente A"));
    const panel = screen.getByTestId("panel-conciliacion");
    expect(panel).toHaveTextContent("m-1 MXN");

    fireEvent.change(screen.getAllByTestId("mock-select")[0], { target: { value: cuentaUsd.id } });
    expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("sin-seleccion");
    fireEvent.click(await screen.findByText("Pago en USD"));
    expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("m-usd USD");
  });

  it("la navegación de vuelta cambia cuenta y descarta la selección y el formulario anteriores", async () => {
    prepararDosCuentas();
    const url = "/tesoreria/conciliacion?estado=Conciliado&cuenta=";
    window.history.replaceState({ idx: 0, key: "usd", usr: null }, "", url + cuentaUsd.id);
    window.history.pushState({ idx: 1, key: "mxn", usr: null }, "", url + cuenta.id);
    render(<BrowserRouter><NuqsAdapter><TooltipProvider><TesoreriaConciliacion /></TooltipProvider></NuqsAdapter></BrowserRouter>);

    fireEvent.click(await screen.findByText("Pago cliente A"));
    expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("m-1 MXN");
    fireEvent.click(screen.getByRole("button", { name: "Movimiento manual" }));
    const dialogo = screen.getByRole("dialog", { name: "Registrar movimiento manual" });
    fireEvent.change(within(dialogo).getByRole("textbox", { name: /Concepto/ }), { target: { value: "Borrador MXN" } });

    window.history.back();
    await waitFor(() => expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("sin-seleccion"));
    expect(screen.queryByRole("dialog", { name: "Registrar movimiento manual" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByText("Pago en USD"));
    expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("m-usd USD");
    expect(screen.getAllByTestId("mock-select")[1]).toHaveValue("Conciliado");
  });

  it("no rompe con isLoading=true (skeleton de VirtualDataTable)", () => {
    mockUseMovimientos.mockReturnValue({ data: [], isLoading: true });
    renderPage();
    seleccionarCuenta();
    expect(screen.queryByText(/No hay movimientos en el auxiliar/)).not.toBeInTheDocument();
    expect(screen.getByText("Fecha")).toBeInTheDocument();
  });

  it("el botón 'Conciliar coincidencias únicas' sigue disponible y deshabilitado sin pendientes", () => {
    mockUseMovimientos.mockReturnValue({
      data: [{ ...movimientos[1] }],
      isLoading: false,
    });
    renderPage();
    seleccionarCuenta();
    expect(screen.getByRole("button", { name: /Conciliar coincidencias únicas/ })).toBeDisabled();
  });
});
