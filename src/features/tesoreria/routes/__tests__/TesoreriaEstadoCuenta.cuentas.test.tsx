import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";
const mock = vi.hoisted(() => ({
  cuentas: vi.fn(), permisos: vi.fn(), estado: vi.fn(), mobile: vi.fn(() => false), pago: vi.fn(), vinculos: vi.fn(),
}));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: mock.mobile }));
vi.mock("@/features/tesoreria/hooks", () => ({ useCuentasBancarias: mock.cuentas }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: mock.permisos }));
vi.mock("@/features/tesoreria/hooks/useEstadoCuenta", () => ({
  useEstadoCuenta: mock.estado,
}));
vi.mock("@/features/tesoreria/hooks/useVinculosPdfPorMovimiento", () => ({
  useVinculosPdfPorMovimiento: mock.vinculos,
}));
vi.mock("@/features/tesoreria/components/DetallePagoSheet", () => ({ DetallePagoSheet: mock.pago }));
import TesoreriaEstadoCuenta from "../TesoreriaEstadoCuenta";

function ConsultaVisible() {
  return <output aria-label="Fechas en la dirección">{useLocation().search}</output>;
}

describe("N03/N04 · estado de cuenta sin cuentas", () => {
  beforeEach(() => {
    mock.mobile.mockReturnValue(false);
    mock.pago.mockReset().mockReturnValue(null);
    mock.vinculos.mockReset().mockReturnValue({ data: undefined });
    document.title = "Iniciar sesión · Libre Carga";
    mock.permisos.mockReturnValue({ canAdminCuentasBancarias: false });
    mock.estado.mockReturnValue({ data: undefined, isLoading: false, isError: false });
    mock.cuentas.mockReturnValue({ data: [], isLoading: false, isError: false, refetch: vi.fn() });
  });
  it.each([true, false])("AG05 abre el lote de la fecha y conserva los filtros al volver, móvil %s", mobile => {
    mock.mobile.mockReturnValue(mobile);
    const cuenta = "00000000-0000-4000-8000-000000000001";
    const lote = "00000000-0000-4000-8000-000000000002";
    const fecha = "2026-08-31";
    mock.cuentas.mockReturnValue({ data: [{ id: cuenta, alias: "Prueba", banco: "Prueba", moneda: "USD" }] });
    const fila = { id: "m", fecha, abono: 100, cargo: 0, saldo_corrido: 110, pago_factura_lote_id: lote, concepto: "Entrada" };
    const data = { cuenta_id: cuenta, moneda: "USD", desde: "2026-08-01", hasta: fecha, movimientos: [fila],
      saldo_inicial: 10, saldo_final: 110, total_entradas: 100, total_salidas: 0, cobertura_historica: "completa" };
    const base = "?cuenta=" + cuenta + "&mes=2026-08&tipo=entradas&q=Entrada";
    const version = mobile ? "&statementId=" + cuenta + "&linea=" + lote + "&version=7" : "";
    const pagina = <MemoryRouter initialEntries={[base + "&fecha=" + fecha + "&lote=" + lote + version]}>
      <TooltipProvider><TesoreriaEstadoCuenta /><ConsultaVisible /></TooltipProvider>
    </MemoryRouter>;
    mock.estado.mockReturnValue({ data: { ...data, movimientos: [{ ...fila, fecha: "2026-08-30" }] } });
    const vista = render(pagina);
    expect(screen.getByText(/No se pudo verificar el lote/)).toBeVisible();
    expect(mock.pago).not.toHaveBeenCalled();
    mock.estado.mockReturnValue({ data: { ...data, movimientos: [fila, { ...fila, id: "otro" }] } });
    const actualizar = () => vista.rerender(<MemoryRouter initialEntries={[base + "&fecha=" + fecha + "&lote=" + lote]}>
      <TooltipProvider><TesoreriaEstadoCuenta /><ConsultaVisible /></TooltipProvider>
    </MemoryRouter>);
    actualizar();
    expect(mock.pago).not.toHaveBeenCalled();
    mock.estado.mockReturnValue({ data });
    actualizar();
    expect(mock.pago.mock.lastCall?.[0]).toMatchObject({ ref_pago: { tipo: "lote_cobro", id: lote },
      enlace: { lote, cuenta, fecha, movimiento: "m" } });
    if (mobile) expect(mock.pago.mock.lastCall?.[0].enlace.deposito).toEqual({ statementId: cuenta, linea: lote, version: 7 });
    act(() => mock.pago.mock.lastCall?.[0].onOpenChange(false));
    expect(screen.getByLabelText("Fechas en la dirección").textContent).toBe(base);
  });

  const abrir = () => render(<MemoryRouter><TesoreriaEstadoCuenta /></MemoryRouter>);
  it("presenta el saldo corrido y abre el pago vinculado en móvil", () => {
    mock.mobile.mockReturnValue(true);
    mock.cuentas.mockReturnValue({ data: [{ id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN" }] });
    mock.estado.mockReturnValue({ data: {
      cuenta_id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN",
      desde: "2026-11-01", hasta: "2026-11-30", cobertura_historica: "completa",
      saldo_inicial: 40, saldo_final: 140, total_entradas: 100, total_salidas: 0,
      movimientos_previos_corte: 0, movimientos: [{
        id: "m1", fecha: "2026-11-04", concepto: "Cobro de flete", referencia: "Ref 1",
        cargo: 0, abono: 100, saldo_corrido: 140, estado_conciliacion: "Conciliado", pago_factura_id: "p1",
      }],
    } });
    render(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1"]}>
      <TooltipProvider><TesoreriaEstadoCuenta /></TooltipProvider>
    </MemoryRouter>);
    const fila = screen.getByText("Cobro de flete").closest("li");
    expect(fila).not.toBeNull();
    const tarjeta = within(fila!);
    expect(tarjeta.getByText("Saldo del auxiliar")).toBeVisible();
    expect(tarjeta.getByText("Registrado").closest("[data-domain]")).toHaveAttribute("data-domain", "conciliacion");
    expect(tarjeta.queryByText("Conciliado")).toBeNull();
    expect(tarjeta.getByText(/MXN.*140\.00/)).toBeVisible();
    fireEvent.click(tarjeta.getByRole("button", { name: "Ver pago" }));
    expect(mock.pago.mock.lastCall?.[0]).toMatchObject({ ref_pago: { tipo: "cobro", id: "p1" } });
  });

  it("explica la configuración faltante al contador, sin abrir un selector vacío", () => {
    abrir();
    expect(screen.getByText(/No hay cuentas bancarias activas/i)).toBeInTheDocument();
    expect(screen.getByText(/Solicita a un administrador/i)).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Cuenta bancaria" })).toBeNull();
    expect(document.title).toBe("Estado de cuenta · Libre Carga");
  });
  it("no confunde un error de carga con una lista vacía", () => {
    mock.cuentas.mockReturnValue({ data: [], isLoading: false, isError: true, refetch: vi.fn() });
    abrir();
    expect(screen.getByText(/No se pudieron cargar las cuentas bancarias/i)).toBeInTheDocument();
    expect(screen.queryByText(/No hay cuentas bancarias activas/i)).toBeNull();
  });

  it("abre la cuenta en el mes del PDF y conserva el periodo en el enlace a conciliación", () => {
    mock.cuentas.mockReturnValue({ data: [{ id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN" }] });
    render(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1&mes=2028-02"]}>
      <TesoreriaEstadoCuenta />
    </MemoryRouter>);
    expect(mock.estado.mock.lastCall).toEqual(["c1", "2028-02-01", "2028-02-29"]);
    expect(screen.getByRole("link", { name: /Ver conciliación de febrero de 2028/ })).toHaveAttribute(
      "href", "/tesoreria/conciliacion?cuenta=c1&mes=2028-02",
    );
  });
  it("reemplaza el mes del PDF por el rango elegido y conserva la cuenta al navegar", () => {
    mock.cuentas.mockReturnValue({ data: [{ id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN" }] });
    render(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1&mes=2028-02&desde=2028-02-31"]}>
      <TesoreriaEstadoCuenta />
      <ConsultaVisible />
    </MemoryRouter>);
    expect(mock.estado.mock.lastCall).toEqual(["c1", "2028-02-01", "2028-02-29"]);

    fireEvent.click(screen.getByRole("button", { name: /^Año$/ }));
    const anio = new Date().getFullYear();
    expect(mock.estado.mock.lastCall).toEqual(["c1", `${anio}-01-01`, `${anio}-12-31`]);
    expect(screen.getByLabelText("Fechas en la dirección")).toHaveTextContent(
      `?cuenta=c1&desde=${anio}-01-01&hasta=${anio}-12-31`,
    );
    expect(screen.getByRole("link", { name: `Ver conciliación de enero de ${anio}` })).toHaveAttribute(
      "href", `/tesoreria/conciliacion?cuenta=c1&mes=${anio}-01`,
    );
  });
  it.each([true, false])("muestra vínculo al PDF y cierre intradía en móvil %s", (mobile) => {
    mock.mobile.mockReturnValue(mobile);
    const href = "/tesoreria/conciliacion?cuenta=c1&mes=2026-08&linea=l1";
    mock.cuentas.mockReturnValue({ data: [{ id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN" }] });
    mock.vinculos.mockReturnValue({ data: new Map([["m1", { estado: "vinculado", href }]]) });
    mock.estado.mockReturnValue({ data: {
      cuenta_id: "c1", alias: "BBVA", moneda: "MXN", desde: "2026-08-19", hasta: "2026-08-31",
      desde_solicitado: "2026-08-01", cobertura_historica: "parcial", saldo_inicial: 100, saldo_final: 60,
      movimientos: [{ id: "m0", fecha: "2026-08-28", concepto: "Salida", cargo: 110, abono: 0,
        saldo_corrido: -10, estado_conciliacion: "Pendiente" },
        { id: "m1", fecha: "2026-08-28", concepto: "Entrada posterior", cargo: 0, abono: 70,
        saldo_corrido: 60, estado_conciliacion: "Conciliado" }],
    } });
    render(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1&mes=2026-08"]}>
      <TooltipProvider><TesoreriaEstadoCuenta /></TooltipProvider>
    </MemoryRouter>);
    expect(screen.getByText(/El orden de movimientos/)).toBeVisible();
    expect(screen.getByText("Cierre del día")).toBeVisible();
    expect(screen.getByText("Saldo final al 31/08/2026")).toBeVisible();
    expect(screen.getByText("Auxiliar del 19/08/2026 al 31/08/2026")).toBeVisible();
    expect(screen.getByText("Vinculado al PDF")).toBeVisible();
    expect(screen.getByRole("link", { name: "Ver evidencia bancaria" })).toHaveAttribute("href", href);
  });
  it("muestra un solo error del extracto, recuperando la cuenta y las fechas elegidas", () => {
    mock.cuentas.mockReturnValue({
      data: [{ id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN" }],
      isLoading: false,
      isError: false,
    });
    const refetch = vi.fn();
    mock.estado.mockReturnValue({ isError: true, isLoading: false, refetch });
    const pagina = <MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1"]}><TesoreriaEstadoCuenta /></MemoryRouter>;
    const { rerender } = render(pagina);
    const consulta = mock.estado.mock.lastCall;
    expect(consulta?.[0]).toBe("c1");
    expect(screen.getByText("No se pudo cargar el estado de cuenta")).toBeInTheDocument();
    expect(screen.queryByText(/0 de 0 movimientos/)).not.toBeInTheDocument();
    expect(screen.queryByText("Saldo inicial")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledOnce();

    mock.estado.mockReturnValue({
      data: {
        cuenta_id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN",
        desde: consulta?.[1], hasta: consulta?.[2], cobertura_historica: "completa",
        saldo_inicial: 0, saldo_final: 0, total_entradas: 0, total_salidas: 0,
        movimientos_previos_corte: 0, movimientos: [],
      },
      isLoading: false,
      isError: false,
    });
    rerender(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1"]}><TesoreriaEstadoCuenta /></MemoryRouter>);
    expect(mock.estado.mock.lastCall).toEqual(consulta);
    expect(screen.queryByText("No se pudo cargar el estado de cuenta")).not.toBeInTheDocument();
    expect(screen.getByText(/0 de 0 movimientos/)).toBeInTheDocument();
  });

  it("permite seleccionar otra cuenta si no está disponible la de un enlace guardado", () => {
    mock.cuentas.mockReturnValue({
      data: [{ id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN" }],
      isLoading: false,
      isError: false,
    });
    render(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=cerrada"]}><TesoreriaEstadoCuenta /></MemoryRouter>);
    expect(screen.getByText("Esta cuenta ya no está disponible. Selecciona otra.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Cuenta bancaria" })).toBeEnabled();
    expect(mock.estado.mock.lastCall?.[0]).toBeNull();
  });

  it("limpia búsqueda y tipo cuando ninguna fila coincide, preservando cuenta y periodo", () => {
    mock.cuentas.mockReturnValue({ data: [{ id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN" }] });
    mock.estado.mockReturnValue({
      data: {
        cuenta_id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN",
        desde: "2026-11-01", hasta: "2026-11-30", cobertura_historica: "completa",
        saldo_inicial: 0, saldo_final: 100, total_entradas: 100, total_salidas: 0,
        movimientos_previos_corte: 0, movimientos: [
          { id: "m1", fecha: "2026-11-04", concepto: "Cobro de flete", referencia: "Ref 1", cargo: 0, abono: 100, saldo_corrido: 100 },
        ],
      },
      isLoading: false,
      isError: false,
    });
    render(<MemoryRouter initialEntries={["/tesoreria/estado-cuenta?cuenta=c1"]}><TesoreriaEstadoCuenta /></MemoryRouter>);
    const consulta = mock.estado.mock.lastCall;
    fireEvent.change(screen.getByRole("searchbox", { name: /Buscar por concepto o referencia, folio o cliente/ }), { target: { value: "sin coincidencias" } });
    expect(screen.getByText("Ningún movimiento coincide con los filtros.")).toBeInTheDocument();
    expect(screen.queryByText("No hay movimientos en el periodo seleccionado.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar búsqueda y tipo" }));
    expect(screen.getByText("Cobro de flete")).toBeInTheDocument();
    expect(mock.estado.mock.lastCall).toEqual(consulta);
  });

  it("cuando sí existen cuentas sin seleccionar, muestra el selector y el mensaje correcto", () => {
    mock.cuentas.mockReturnValue({ data: [{ id: "c1", alias: "BBVA MXN", banco: "BBVA", moneda: "MXN" }], isLoading: false, isError: false, refetch: vi.fn() });
    abrir();
    expect(screen.getByRole("combobox", { name: "Cuenta bancaria" })).not.toBeDisabled();
    expect(screen.getByText(/Selecciona una cuenta para ver su estado de cuenta/i)).toBeInTheDocument();
  });
});
