import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { clickFueraDelDialogo, esperarTickRadix } from "@/test/helpers/dialogOutsideClick";
import { DialogRegistrarPago } from "../DialogRegistrarPago";

const mocks = vi.hoisted(() => ({
  cuentas: [] as { id: string; banco: string; alias: string; moneda: string; activa: boolean }[],
  submit: vi.fn(), isPending: false, timbrandoRep: false, saldo: 116 as number | undefined, cargandoSaldo: false,
}));
vi.mock("@/features/catalogos/hooks", () => ({ useExchangeRates: () => ({ data: { usdMxn: 20, eurMxn: 22 } }) }));
vi.mock("@/features/facturacion/hooks", () => ({ usePagosFactura: () => ({ data: [] }) }));
vi.mock("@/features/tesoreria/hooks", () => ({ useCuentasBancarias: () => ({ data: mocks.cuentas }) }));
vi.mock("@/features/facturacion/hooks/useSaldoFactura", () => ({
  useNotasCreditoAplicadas: () => ({ data: [] }),
  useSaldoFacturaServidor: () => ({ data: mocks.saldo, isLoading: mocks.cargandoSaldo }),
}));
vi.mock("@/features/facturacion/hooks/useRegistrarPagoSubmit", () => ({
  useRegistrarPagoSubmit: (onSuccess: () => void) => ({
    submit: (args: unknown) => { mocks.submit(args); onSuccess(); },
    isPending: mocks.isPending, timbrandoRep: mocks.timbrandoRep,
  }),
}));

const factura = { id: "factura-a4", numero: "A4", total: 116, moneda: "MXN", metodoPago: "PPD", estado: "Emitida" };

function montar(moneda = "MXN") {
  const onClose = vi.fn();
  function Harness() {
    const [open, setOpen] = useState(true);
    return <TooltipProvider>
      <button type="button" onClick={() => setOpen(true)}>Reabrir</button>
      <DialogRegistrarPago open={open} factura={{ ...factura, moneda }} onOpenChange={(v) => { onClose(v); setOpen(v); }} />
    </TooltipProvider>;
  }
  render(<Harness />);
  return onClose;
}

const rutas = ["Cancelar", "Escape", "X", "exterior"] as const;
async function solicitarCierre(ruta: typeof rutas[number]) {
  if (ruta === "Escape") {
    // El foco real queda en el campo capturado; un Hint abierto en la fecha
    // consume su propio Escape antes que el diálogo.
    const notas = screen.getByLabelText("Notas");
    act(() => notas.focus());
    await esperarTickRadix();
    fireEvent.keyDown(notas, { key: "Escape" });
  }
  else if (ruta === "exterior") { await esperarTickRadix(); await clickFueraDelDialogo(); }
  else fireEvent.click(screen.getByRole("button", { name: ruta === "X" ? "Cerrar" : "Cancelar" }));
}

function capturar() {
  fireEvent.change(screen.getByLabelText("Monto del pago"), { target: { value: "55" } });
  fireEvent.change(screen.getByLabelText("Referencia"), { target: { value: "SPEI-55" } });
  fireEvent.change(screen.getByLabelText("Notas"), { target: { value: "Captura sin guardar" } });
}

beforeEach(() => {
  Object.assign(mocks, { isPending: false, timbrandoRep: false, saldo: 116, cargandoSaldo: false });
  mocks.submit.mockClear();
});

it("distingue el saldo en consulta, el estimado y el confirmado", () => {
  mocks.saldo = undefined;
  mocks.cargandoSaldo = true;
  const pago = <TooltipProvider><DialogRegistrarPago open factura={factura} onOpenChange={vi.fn()} /></TooltipProvider>;
  const { rerender } = render(pago);
  expect(screen.getByText("Consultando saldo…")).toBeInTheDocument();
  expect(screen.queryByText("Saldo estimado:")).not.toBeInTheDocument();
  mocks.cargandoSaldo = false;
  rerender(<TooltipProvider><DialogRegistrarPago open factura={factura} onOpenChange={vi.fn()} /></TooltipProvider>);
  expect(screen.getByText("Saldo estimado:")).toBeInTheDocument();
  mocks.saldo = 42;
  rerender(<TooltipProvider><DialogRegistrarPago open factura={factura} onOpenChange={vi.fn()} /></TooltipProvider>);
  expect(screen.getByText("Saldo:")).toHaveTextContent("Saldo: MXN 42.00");
  expect(mocks.submit).not.toHaveBeenCalled();
});

describe("61: cierre de Registrar pago conserva captura hasta descartar", () => {
  it.each(rutas)("%s pide confirmación; continuar conserva datos y descartar cierra una vez", async (ruta) => {
    const onClose = montar();
    await waitFor(() => expect(screen.getByLabelText("Monto del pago")).toHaveValue("116"));
    capturar();
    await solicitarCierre(ruta);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Seguir capturando" }));
    expect(screen.getByLabelText("Monto del pago")).toHaveValue("55");
    expect(screen.getByLabelText("Referencia")).toHaveValue("SPEI-55");
    expect(screen.getByLabelText("Notas")).toHaveValue("Captura sin guardar");
    await solicitarCierre(ruta);
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
    expect(mocks.submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reabrir" }));
    await waitFor(() => expect(screen.getByLabelText("Monto del pago")).toHaveValue("116"));
    expect(screen.getByLabelText("Referencia")).toHaveValue("");
    expect(screen.getByLabelText("Notas")).toHaveValue("");
  });

  it.each(rutas)("%s sin cambios cierra directamente", async (ruta) => {
    const onClose = montar();
    await waitFor(() => expect(screen.getByLabelText("Monto del pago")).toHaveValue("116"));
    await solicitarCierre(ruta);
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it.each(rutas)("%s no cierra durante un pago pendiente", async (ruta) => {
    mocks.isPending = true;
    const onClose = montar();
    await solicitarCierre(ruta);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("el éxito del guardado cierra una vez sin pedir descarte", async () => {
    const onClose = montar();
    await waitFor(() => expect(screen.getByLabelText("Monto del pago")).toHaveValue("116"));
    capturar();
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ monto: 55, referencia: "SPEI-55", notas: "Captura sin guardar" }));
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});


describe("AUD88/91: formulario de cobro", () => {
  it.each([false, true])("espera la captura de la factura nueva antes de enviar, cierre previo %s", (cerrar) => {
    const dialogo = (id: string, open = true) => <TooltipProvider>
      <DialogRegistrarPago open={open} factura={{ ...factura, id, moneda: "USD" }} onOpenChange={vi.fn()} />
    </TooltipProvider>;
    const vista = render(dialogo("anterior"));
    fireEvent.change(screen.getByLabelText("Tipo de cambio del pago"), { target: { value: "18.1903" } });
    capturar();
    if (cerrar) vista.rerender(dialogo("anterior", false));

    mocks.saldo = undefined;
    mocks.cargandoSaldo = true;
    vista.rerender(dialogo("nueva"));
    const guardar = screen.getByRole("button", { name: "Registrar pago" });
    expect(guardar).toBeDisabled();
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(mocks.submit).not.toHaveBeenCalled();

    mocks.saldo = 72;
    mocks.cargandoSaldo = false;
    vista.rerender(dialogo("nueva"));
    expect(screen.getByLabelText("Tipo de cambio del pago")).toHaveValue("20");
    fireEvent.click(guardar);
    expect(mocks.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      facturaId: "nueva", monto: 72, tipoCambio: 20, referencia: "", clientRequestId: expect.any(String),
    }));
  });

  it("muestra valuación MXN aunque el pago y la factura sean USD", async () => {
    montar("USD");
    await waitFor(() => expect(screen.getByLabelText("Tipo de cambio del pago")).toHaveValue("20"));
    fireEvent.change(screen.getByLabelText("Monto del pago"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Tipo de cambio del pago"), { target: { value: "18.1903" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar pago" }));
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ monto: 1, montoAplicado: 1, tipoCambio: 18.1903 }));
  });
  it("el catálogo del cobro recibido omite99 y conserva transferencia03", async () => {
    montar();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Forma de pago" }), { key: "ArrowDown" });
    expect(await screen.findByRole("option", { name: /03 - Transferencia/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /99 - Por definir/ })).not.toBeInTheDocument();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

it("RF-002 bloquea la cuenta retirada durante la captura, incluso al enviar con Enter", async () => {
  mocks.cuentas = [{ id: "rf", alias: "Cobros RF", banco: "Banco", moneda: "MXN", activa: true }];
  const dialogo = () => <TooltipProvider><DialogRegistrarPago open factura={factura} onOpenChange={vi.fn()} /></TooltipProvider>;
  const vista = render(dialogo());
  const selector = screen.getByRole("combobox", { name: /Cuenta donde entró/ });
  fireEvent.keyDown(selector, { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: /Cobros RF/ }), { key: "Enter" });
  await waitFor(() => expect(selector).toHaveTextContent("Cobros RF"));
  mocks.cuentas = [];
  vista.rerender(dialogo());
  expect(screen.getByText(/ya no está disponible en MXN/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Registrar pago" })).toBeDisabled();
  fireEvent.submit(screen.getByLabelText("Monto del pago").closest("form")!);
  expect(mocks.submit).not.toHaveBeenCalled();
  fireEvent.keyDown(selector, { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: /No registrar en banco/ }), { key: "Enter" });
  expect(screen.getByRole("button", { name: "Registrar pago" })).toBeEnabled();
});
