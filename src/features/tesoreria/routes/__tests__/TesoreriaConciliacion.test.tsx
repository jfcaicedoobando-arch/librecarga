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
import { describe, it, expect, vi, beforeEach, onTestFinished } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { BrowserRouter, MemoryRouter } from "react-router";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import type { useVirtualizer } from "@tanstack/react-virtual";
import { TooltipProvider } from "@/components/ui/tooltip";
import * as sesion from "@/lib/auth/authOperationScope";
import * as traspasos from "../../services/traspasoHistorico";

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
const mockSaldos = vi.fn();
const mockUseConciliacionResumen = vi.fn();
const mockUseMovimientos = vi.fn();
const mockUseImportarMovimientos = vi.fn();
const mockUseConciliarPago = vi.fn();
const mockRegistrarManual = vi.fn();
const { consultaPdf } = vi.hoisted(() => ({ consultaPdf: vi.fn() }));
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: consultaPdf }));

vi.mock("@/features/tesoreria/hooks", () => ({
  useCuentasBancarias: () => mockUseCuentasBancarias(),
  useSaldosCuentas: () => mockSaldos(),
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

const { revisar, permiso } = vi.hoisted(() => ({ revisar: vi.fn(), permiso: vi.fn() }));
vi.mock("../../hooks/useRevisionMes", () => ({ useRevisionMes: revisar, useApuntesHistorialBancario: () => ({}) }));
vi.mock("../../components/PanelEstadoPdf", () => ({ PanelEstadoPdf: () => null }));
vi.mock("../../components/mcp/SolicitudesMcp", () => ({ SolicitudesMcp: () => null }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: permiso,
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
    permiso.mockReturnValue({ canCapturarMovimientoBancario: true });
    mockUseCuentasBancarias.mockReturnValue({ data: [cuenta] });
    mockSaldos.mockReturnValue({ data: [], isLoading: false });
    mockUseMovimientos.mockReturnValue({ data: movimientos, isLoading: false });
    mockUseImportarMovimientos.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    mockUseConciliarPago.mockReturnValue({ mutateAsync: vi.fn() });
    mockRegistrarManual.mockReset();
    consultaPdf.mockReset().mockReturnValue({});
    mockUseConciliacionResumen.mockReturnValue({
      data: {
        total_movimientos: 2, pendientes: 1, conciliados: 1, ignorados: 0,
        cargos_pendientes: 0, abonos_pendientes: 0,
      },
      isLoading: false,
    });
  });

  it("pliega Asociación a pagos al revisar un traspaso y la abre al volver a los movimientos", async () => {
    verificarEmpresa.mockReturnValue(true);
    permiso.mockReturnValue({ canCapturarMovimientoBancario: true, role: "contador" });
    const ambito = vi.spyOn(sesion, "captureAuthDataScope").mockReturnValue({
      role: "contador", organizationId: "org", userId: "usuario", generation: 1, isCurrent: () => true, assertCurrent: vi.fn(),
    });
    const linea = { id: "salida", fecha: "2026-08-31", concepto: "E62 TRASPASO ENTRE CUENTAS", referencia: "1000.0177.01",
      importe: -1840, statementId: "pdf", version: 1, versionLinea: "v1", ocurrencia: 1, archivo: "banco.pdf", vinculos: [], revision: null };
    const consultar = vi.spyOn(traspasos, "consultarFx").mockResolvedValue({ par: {
      cuenta: cuenta.id, linea: linea.id, fecha: linea.fecha, referencia: linea.referencia, estado: "disponible",
      contraparte: "entrada", tipoCambio: 18.4,
      origen: { cuenta: cuenta.id, alias: cuenta.alias, moneda: "MXN", linea: linea.id, importe: 1840, statementId: "pdf", version: 1 },
      destino: { cuenta: cuentaUsd.id, alias: cuentaUsd.alias, moneda: "USD", linea: "entrada", importe: 100, statementId: "pdf-usd", version: 1 },
    } });
    onTestFinished(() => { consultar.mockRestore(); ambito.mockRestore(); });
    revisar.mockReturnValue({ q: { data: { moneda: "MXN", filas: [linea], movimientos: [] } },
      filtro: "", marcados: [], descargar: {}, accion: { reset: vi.fn() } });
    render(<QueryClientProvider client={new QueryClient()}>
      <NuqsTestingAdapter hasMemory searchParams="?cuenta=cta-1&mes=2026-08">
        <MemoryRouter><TooltipProvider><TesoreriaConciliacion /></TooltipProvider></MemoryRouter>
      </NuqsTestingAdapter>
    </QueryClientProvider>);
    const titulo = screen.getByText("Asociación a pagos", { selector: "summary" });
    const bloque = titulo.closest("details");
    expect(bloque).toHaveAttribute("open");
    expect(titulo).not.toBeVisible();
    const abrir = () => screen.getByRole("button", { name: /Detalle del 31\/08\/2026/ });
    fireEvent.click(abrir());
    expect(await screen.findByRole("button", { name: "Revisar traspaso" })).toBeVisible();
    expect(consultar).toHaveBeenCalledOnce();
    expect(bloque).not.toHaveAttribute("open");
    expect(titulo).toBeVisible();
    fireEvent.click(titulo);
    expect(bloque).toHaveAttribute("open");
    fireEvent.click(titulo);
    fireEvent.click(screen.getByRole("button", { name: /Cerrar detalle/ }));
    await waitFor(() => expect(bloque).toHaveAttribute("open"));
    expect(titulo).not.toBeVisible();
    await waitFor(() => expect(abrir()).toHaveFocus());
  });

  it("no muestra saldos retenidos cuando se actualiza la cuenta o falla la consulta", () => {
    mockUseCuentasBancarias.mockReturnValue({ data: [{ ...cuenta, fecha_saldo_inicial: "2026-07-01" }] });
    const previo = [{ id: cuenta.id, saldo: 1234 }];
    mockSaldos.mockReturnValue({ data: previo });
    const pagina = () => <NuqsTestingAdapter searchParams="?cuenta=cta-1&mes=2026-08">
      <MemoryRouter><TooltipProvider><TesoreriaConciliacion /></TooltipProvider></MemoryRouter>
    </NuqsTestingAdapter>;
    const { rerender } = render(pagina());
    expect(screen.getByText("Acumulado desde el 01/07/2026")).toBeVisible();
    expect(screen.getByText("MXN 1,234.00")).toBeVisible();
    mockSaldos.mockReturnValue({ data: previo, isFetching: true });
    rerender(pagina());
    expect(screen.getByText("Actualizando saldo…")).toBeVisible();
    expect(screen.queryByText("MXN 1,234.00")).toBeNull();
    mockSaldos.mockReturnValue({ data: previo, isError: true });
    rerender(pagina());
    expect(screen.queryByText("MXN 1,234.00")).toBeNull();
    expect(screen.queryByText("Actualizando saldo…")).toBeNull();
    mockSaldos.mockReturnValue({ data: [{ id: cuenta.id, saldo: 123 }] });
    rerender(pagina());
    expect(screen.getByText("MXN 123.00")).toBeVisible();
  });

  it("protege la vuelta al cobro que inició la revisión y conserva el ancla", () => {
    const from = "/facturacion/11111111-1111-4111-8111-111111111111?tab=cobros#cobro-22222222-2222-4222-8222-222222222222";
    permiso.mockReturnValue({ role: "contador" });
    const pagina = (origen: string) => <NuqsTestingAdapter><MemoryRouter initialEntries={[{ pathname: "/tesoreria/conciliacion", state: { from: origen } }]}>
      <TooltipProvider><TesoreriaConciliacion /></TooltipProvider>
    </MemoryRouter></NuqsTestingAdapter>;
    const vista = render(pagina(from));
    expect(screen.getByRole("link", { name: "Volver al cobro" })).toHaveAttribute("href", from);
    vista.unmount();
    render(pagina("//externo.invalid" + from));
    expect(screen.queryByRole("link", { name: "Volver al cobro" })).toBeNull();
  });

  it("conserva la línea tras crear un cargo, reconoce el apunte y exige confirmar el vínculo aparte", async () => {
    verificarEmpresa.mockReturnValue(true);
    permiso.mockReturnValue({ canCapturarMovimientoBancario: true, role: "tesorero" });
    const enviar = vi.fn();
    const linea = { id: "linea", fecha: "2026-08-31", concepto: "Comisión de envío", referencia: "", importe: -4,
      versionLinea: "v1", ocurrencia: 1, archivo: "banco.pdf", vinculos: [], revision: null };
    const otros = { ...linea, id: "otro", concepto: "Traspaso", importe: -3300, aplicado: 0, version: "v2" };
    const nuevo = { ...otros, ...linea, id: "nuevo" };
    const lista = [otros];
    revisar.mockReturnValue({ q: { data: { moneda: "MXN", filas: [linea], movimientos: lista } },
      seleccion: linea.id, filtro: "", marcados: [], descargar: {}, accion: { mutateAsync: enviar } });
    const pagina = () => <NuqsTestingAdapter searchParams="?cuenta=cta-1&mes=2026-08&linea=linea">
      <MemoryRouter><TooltipProvider><TesoreriaConciliacion /></TooltipProvider></MemoryRouter>
    </NuqsTestingAdapter>;
    const client = new QueryClient();
    const vista = render(pagina(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    expect(consultaPdf).toHaveBeenLastCalledWith(["m-1", "m-2"], expect.objectContaining({ cuenta: "cta-1", mes: "2026-08" }));
    const crear = () => screen.queryByRole("button", { name: "Crear un movimiento nuevo en el auxiliar" });
    fireEvent.click(screen.getByText("¿Falta un pago?"));
    expect(screen.getByText(/puede duplicar el cargo/)).toBeVisible();
    fireEvent.click(crear()!);
    const modal = within(screen.getByRole("dialog", { name: "Crear apunte desde el PDF" }));
    expect(modal.getByLabelText(/Concepto/)).toHaveValue(linea.concepto);
    expect(modal.getByLabelText("Referencia")).toHaveValue("");
    mockRegistrarManual.mockImplementationOnce((_payload, opciones) => opciones.onSuccess());
    fireEvent.click(modal.getByRole("button", { name: "Guardar cargo de MXN 4.00" }));
    expect(mockRegistrarManual).toHaveBeenCalledOnce();
    expect(mockRegistrarManual.mock.calls[0][0]).toMatchObject({ cuentaBancariaId: cuenta.id, fecha: linea.fecha,
      concepto: linea.concepto, cargo: 4, abono: 0, referencia: "" });
    expect(enviar).not.toHaveBeenCalled();
    lista.push(nuevo);
    vista.rerender(pagina());
    expect(crear()).toBeNull();
    expect(screen.getByText(/Misma fecha e importe/)).toBeVisible();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Otros apuntes para distribuir/ }));
    expect(screen.getAllByRole("spinbutton")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Ocultar otros apuntes" }));
    fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Cotejado" } });
    fireEvent.click(screen.getByRole("button", { name: /Aplicar MXN 4\.00/ }));
    expect(enviar).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Vincular cargo por MXN 4.00" })); });
    expect(enviar).toHaveBeenCalledWith({ tipo: "confirmar", datos: { modo: "remesa",
      partidas: [expect.objectContaining({ movimiento: "nuevo", importe: 4, linea: "linea" })] } });
    expect(mockRegistrarManual).toHaveBeenCalledOnce();
  });

  it.each([true, false])("separa el pago pendiente de la evidencia bancaria en móvil %s", (mobile) => {
    useMobile.mockReturnValue(mobile);
    consultaPdf.mockReturnValue({ data: new Map([["m-1", { estado: "vinculado", href: "/pdf" }]]) });
    renderPage();
    seleccionarCuenta();
    expect(screen.getByText("Vinculado al PDF")).toBeVisible();
    expect(screen.getAllByText("Sin pago asociado").length).toBeGreaterThan(1);
    const ver = screen.getByRole("link", { name: "Ver evidencia bancaria" });
    expect(ver).toHaveAttribute("href", "/pdf");
    fireEvent.click(ver);
    expect(screen.queryByRole("dialog", { name: "Detalle del movimiento" })).toBeNull();
    if (!mobile) expect(screen.getByTestId("panel-conciliacion")).toHaveTextContent("sin-seleccion");
  });

  it("rechaza una confirmación visual cuando falla la consulta PDF y permite reintentar", () => {
    const refetch = vi.fn();
    consultaPdf.mockReturnValue({ isError: true, refetch });
    renderPage();
    seleccionarCuenta();
    expect(screen.queryByText("Vinculado al PDF")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();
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
      expect(dialogo.queryByText(/Captura la fecha|Captura el concepto|El importe debe/)).toBeNull();
      fireEvent.blur(dialogo.getByRole("textbox", { name: /Fecha/ }));
      fireEvent.blur(dialogo.getByRole("textbox", { name: /Importe/ }));
      expect(dialogo.getByText(/El importe debe/)).toBeVisible();
      fireEvent.blur(dialogo.getByRole("textbox", { name: /Concepto/ }));
      expect(dialogo.getByText(/Captura el concepto/)).toBeVisible();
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
    expect(screen.getByText("No hay movimientos en el auxiliar con el filtro «Sin pago asociado».")).toBeInTheDocument();
  });

  it("separa los cargos de la lista y no recupera el detalle al volver al filtro anterior", () => {
    const cargo = { ...movimientos[0], cargo: 495, abono: 0 };
    consultaPdf.mockReturnValue({ data: new Map([[cargo.id, { estado: "vinculado", directo: true }]]) });
    mockUseMovimientos.mockImplementation(filtros => ({
      data: [cargo, movimientos[1]].filter(m => filtros?.estado === "todos" || m.estado_conciliacion === filtros?.estado),
      isLoading: false,
    }));
    renderPage();
    seleccionarCuenta();
    const filtrar = (value: string) => fireEvent.change(screen.getAllByTestId("mock-select")[1], { target: { value } });
    const aviso = () => screen.queryByText(/Cargos directos en esta lista/);
    const panel = () => screen.getByTestId("panel-conciliacion");
    fireEvent.click(screen.getByText(cargo.concepto));
    expect(panel()).toHaveTextContent("m-1 MXN");
    expect(aviso()).toHaveTextContent(/1.*495/);
    filtrar("Conciliado");
    expect(aviso()).toBeNull();
    expect(panel()).toHaveTextContent("sin-seleccion");
    filtrar("Ignorado");
    expect(aviso()).toBeNull();
    filtrar("todos");
    expect(aviso()).toHaveTextContent(/1.*495/);
    filtrar("Pendiente");
    expect(panel()).toHaveTextContent("sin-seleccion");
    expect(aviso()).toHaveTextContent(/1.*495/);
  });

  it("cierra el movimiento si cambia el registro o se pierde la evidencia que advertía del cargo", () => {
    const cargo = { ...movimientos[0], cargo: 495, abono: 0 };
    mockUseMovimientos.mockReturnValue({ data: [cargo], isLoading: false });
    consultaPdf.mockReturnValue({ data: new Map([[cargo.id, { estado: "vinculado", directo: true }]]) });
    const pagina = () => <NuqsTestingAdapter searchParams="?cuenta=cta-1"><MemoryRouter>
      <TooltipProvider><TesoreriaConciliacion /></TooltipProvider>
    </MemoryRouter></NuqsTestingAdapter>;
    const vista = render(pagina());
    const abrir = () => fireEvent.click(screen.getByText(cargo.concepto));
    const panel = () => screen.getByTestId("panel-conciliacion");
    abrir();
    expect(panel()).toHaveTextContent("m-1 MXN");
    consultaPdf.mockReturnValue({});
    vista.rerender(pagina());
    expect(panel()).toHaveTextContent("sin-seleccion");
    abrir();
    mockUseMovimientos.mockReturnValue({ data: [{ ...cargo, cargo: 500 }], isLoading: false });
    vista.rerender(pagina());
    expect(panel()).toHaveTextContent("sin-seleccion");
    mockUseMovimientos.mockReturnValue({ data: [cargo], isLoading: false });
    vista.rerender(pagina());
    expect(panel()).toHaveTextContent("sin-seleccion");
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
