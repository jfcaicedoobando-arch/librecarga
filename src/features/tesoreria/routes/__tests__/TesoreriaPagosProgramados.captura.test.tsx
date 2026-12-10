import { claveIntentoPago, iniciarIntentoPago, leerIntentoPago, terminarIntentoPago, rechazoDefinitivoPago } from "@/features/tesoreria/domain/intentoPagoProgramado";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ejecutarPagoProgramado } from "@/features/tesoreria/services/ejecutarPagoProgramado";
import { fetchPagosProgramables, type FacturaProgramableRow } from "@/features/tesoreria/services/pagosProgramados";
import TesoreriaPagosProgramados from "../TesoreriaPagosProgramados";

const factura: FacturaProgramableRow = {
  id: "f1", proveedor_nombre: "Naviera de prueba", folio_proveedor: "FP1",
  fecha_emision: "2020-08-10", fecha_vencimiento: "2020-08-20", fecha_programada_pago: "2020-08-18",
  moneda: "USD", tipo_cambio_usd: 19.5, total: 50, saldo: 16, estado: "Vigente", estado_aprobacion: "aprobada",
};

vi.mock("@/features/tesoreria/services/pagosProgramados", () => ({
  fetchPagosProgramables: vi.fn(async () => [factura]),
}));
vi.mock("@/features/tesoreria/services/ejecutarPagoProgramado", () => ({ ejecutarPagoProgramado: vi.fn() }));
vi.mock("@/features/tesoreria/hooks/useTesoreriaCuentas", () => ({
  useCuentasBancarias: () => ({ data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ canPagarProveedor: true }) }));

const titulo = "Registrar pago realizado";
const advertencia = "¿Descartar los cambios?";
const referencia = "Transferencia de prueba";

async function abrirDialogo() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <NuqsAdapter>
          <TooltipProvider><TesoreriaPagosProgramados /></TooltipProvider>
        </NuqsAdapter>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Registrar pago" }));
  // Radix activa la escucha de clic exterior en el siguiente turno.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
}

const pedirCierre = {
  Cancelar: () => fireEvent.click(screen.getByRole("button", { name: "Cancelar" })),
  X: () => fireEvent.click(screen.getByRole("button", { name: "Cerrar" })),
  Escape: () => fireEvent.keyDown(screen.getByLabelText("Referencia"), { key: "Escape" }),
  exterior: () => {
    const fondo = screen.getByRole("dialog", { name: titulo }).previousElementSibling!;
    fireEvent.pointerDown(fondo, { button: 0 });
    fireEvent.click(fondo);
  },
};

describe("Registro de pago programado", () => {
  beforeEach(() => {
    vi.mocked(ejecutarPagoProgramado).mockReset();
    vi.mocked(fetchPagosProgramables).mockReset().mockResolvedValue([factura]);
    localStorage.clear();
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_clave: string, fn: () => unknown) => Promise.resolve().then(fn) } });
    setAuthSnapshot({ userId: "u1", organizationId: "o1", organizationName: null, email: null, role: "tesorero", effectiveRole: "tesorero" });
  });

  it("FIN-H05 comparte la reserva y distingue un pago nuevo de una captura anterior", async () => {
    const datos = { cuentaBancariaId: "cuenta", referencia, monto: 100, fecha: "2026-12-09", metodoPago: "Transferencia" };
    const [a, b] = await Promise.all([iniciarIntentoPago("clave", datos, null, "USD"), iniciarIntentoPago("clave", datos, null, "USD")]);
    expect(a.requestId).toBe(b.requestId);
    await expect(iniciarIntentoPago("clave", datos, null, "EUR")).rejects.toThrow("moneda");
    await terminarIntentoPago("clave", a.requestId, true);
    expect(leerIntentoPago("clave")).toEqual({ confirmado: a.requestId });
    await expect(iniciarIntentoPago("clave", datos, null, "USD")).rejects.toThrow("otra pestaña");
    const nuevo = await iniciarIntentoPago("clave", datos, a.requestId, "USD");
    expect(nuevo.requestId).not.toBe(a.requestId);
    await terminarIntentoPago("clave", nuevo.requestId, false);
    await expect(iniciarIntentoPago("clave", datos, null, "USD")).rejects.toThrow("otra pestaña");
  });

  it("FIN-H05 sólo descarta rechazos definitivos del servidor", () => {
    for (const code of ["08006", "08007", "40003"]) expect(rechazoDefinitivoPago({ code })).toBe(false);
    for (const code of ["22023", "23505", "P0001", "42501"]) expect(rechazoDefinitivoPago({ code })).toBe(true);
    expect(rechazoDefinitivoPago({ code: "42501", message: "LC_PAGO_PROGRAMADO_EN_PROCESO" })).toBe(false);
    expect(rechazoDefinitivoPago({ code: "42501" }, true)).toBe(false);
    expect(rechazoDefinitivoPago({ code: "P0001", message: "LC_CUENTA_SALDO_INSUFICIENTE: falta saldo" }, true)).toBe(true);
  });

  it("FIN-H05 actualiza la factura tras el rechazo en USD y reabre con la cotización de EUR", async () => {
    const error = { code: "22023", message: "LC_PAGO_MONEDA_CAMBIO: divisa corregida" };
    vi.mocked(ejecutarPagoProgramado).mockRejectedValueOnce(error);
    await abrirDialogo();
    vi.mocked(fetchPagosProgramables).mockResolvedValue([{ ...factura, moneda: "EUR", tipo_cambio_usd: 23.1 }]);
    fireEvent.keyDown(screen.getByLabelText("Medio de pago"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Efectivo" }));
    fireEvent.submit(screen.getByLabelText("Referencia").closest("form")!);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: titulo })).not.toBeInTheDocument());
    expect(vi.mocked(ejecutarPagoProgramado).mock.calls[0][0].moneda).toBe("USD");
    await screen.findAllByText(/EUR 16\.00/);
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(screen.getByLabelText("Tipo de cambio (MXN por EUR) *")).toHaveValue("23.1");
    expect(screen.getByLabelText("Monto *")).toBeEnabled();
    expect(rechazoDefinitivoPago(error, true)).toBe(false);
  });

  it("FIN-H05 mantiene la llave incierta si la moneda cambió antes de recuperar el pago", async () => {
    const ejecutar = vi.mocked(ejecutarPagoProgramado);
    ejecutar.mockRejectedValueOnce({ code: "08006" })
      .mockRejectedValueOnce({ code: "22023", message: "LC_PAGO_MONEDA_CAMBIO: divisa corregida" });
    await abrirDialogo();
    fireEvent.keyDown(screen.getByLabelText("Medio de pago"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Efectivo" }));
    fireEvent.submit(screen.getByLabelText("Referencia").closest("form")!);
    const confirmar = await screen.findByRole("button", { name: "Confirmar el pago original" });
    await waitFor(() => expect(confirmar).toBeEnabled());
    fireEvent.click(confirmar);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: titulo })).not.toBeInTheDocument());
    expect(ejecutar).toHaveBeenCalledTimes(2);
    expect(leerIntentoPago(claveIntentoPago(factura.id))).toMatchObject({
      moneda: "USD", requestId: ejecutar.mock.calls[0][0].requestId,
    });
  });

  it("toma saldo y tipo de cambio de la factura como valores iniciales y cierra si se restauran", async () => {
    await abrirDialogo();
    const monto = screen.getByLabelText("Monto *");
    expect(monto).toHaveValue("16");
    expect(screen.getByLabelText("Tipo de cambio (MXN por USD) *")).toHaveValue("19.5");
    fireEvent.change(monto, { target: { value: "14" } });
    fireEvent.change(monto, { target: { value: "16" } });
    pedirCierre.Cancelar();
    expect(screen.queryByRole("dialog", { name: titulo })).not.toBeInTheDocument();
    expect(screen.queryByText(advertencia)).not.toBeInTheDocument();
  });

  it.each(Object.entries(pedirCierre))("protege la referencia al intentar cerrar por %s", async (_via, cerrar) => {
    await abrirDialogo();
    const campo = screen.getByLabelText("Referencia");
    act(() => campo.focus());
    fireEvent.change(campo, { target: { value: referencia } });
    cerrar();

    const alerta = screen.getByRole("alertdialog", { name: advertencia });
    fireEvent.click(within(alerta).getByRole("button", { name: "Seguir capturando" }));
    expect(screen.getByLabelText("Referencia")).toHaveValue(referencia);
    pedirCierre.Cancelar();
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(screen.queryByRole("dialog", { name: titulo })).not.toBeInTheDocument();
    expect(ejecutarPagoProgramado).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(screen.getByLabelText("Referencia")).toHaveValue("");
  });

  it.each([undefined, "08006", "40003"])("FIN-H05 bloquea envíos duplicados, conserva el intento incierto %s al reabrir y cierra al confirmar", async (code) => {
    const ejecutar = vi.mocked(ejecutarPagoProgramado);
    let fallarIntento: (error: Error) => void = () => {};
    ejecutar.mockImplementationOnce(() => new Promise((_resolve, reject) => { fallarIntento = reject; }));
    ejecutar.mockResolvedValueOnce({ pago_id: "p1", movimiento_id: null, saldo_cuenta_restante: null });
    await abrirDialogo();
    fireEvent.keyDown(screen.getByLabelText("Medio de pago"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Efectivo" }));
    const campo = screen.getByLabelText("Referencia");
    fireEvent.change(campo, { target: { value: referencia } });
    const form = campo.closest("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByRole("dialog", { name: titulo })).toHaveAttribute("aria-busy", "true"));
    for (const cerrar of Object.values(pedirCierre)) cerrar();
    expect(screen.queryByText(advertencia)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Referencia")).toHaveValue(referencia);
    expect(ejecutar).toHaveBeenCalledOnce();

    fallarIntento(Object.assign(new Error("Respuesta fallida de prueba"), { code }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: titulo })).toHaveAttribute("aria-busy", "false"));
    expect(screen.getByLabelText("Referencia")).toHaveValue(referencia);
    expect(screen.getByLabelText("Monto *")).toBeDisabled();
    pedirCierre.Cancelar();
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(screen.getByLabelText("Referencia")).toHaveValue(referencia);
    expect(screen.getByLabelText("Monto *")).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Referencia").closest("form")!);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: titulo })).not.toBeInTheDocument());
    expect(ejecutar).toHaveBeenCalledTimes(2);
    expect(ejecutar.mock.calls[0][0].requestId).toBeTruthy();
    expect(ejecutar.mock.calls[1][0].requestId).toBe(ejecutar.mock.calls[0][0].requestId);
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(screen.getByLabelText("Monto *")).toBeEnabled();
    expect(screen.getByLabelText("Referencia")).toHaveValue("");
  });
});
