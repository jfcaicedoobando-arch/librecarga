import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DialogCobroLoteDatos } from "@/features/facturacion/components/DialogCobroLoteDatos";
import { DialogPagoLoteDatos } from "../DialogPagoLoteDatos";

const datos = {
  moneda: "MXN", fecha: "2026-10-20", onFecha: vi.fn(), total: "100", onTotal: vi.fn(),
  saldoTotal: 100, tcDof: null, cuentaId: "b", onCuentaId: vi.fn(), referencia: "", onReferencia: vi.fn(),
  cuentasMoneda: [
    { id: "a", alias: "Principal", banco: "Banco", moneda: "MXN", numero_cuenta: "1234561111" },
    { id: "b", alias: "Principal", banco: "Banco", moneda: "MXN", numero_cuenta: "1234562222" },
  ],
};

it.each(["cobro", "pago"])("identifica el banco elegido en el %s en lote por su terminación", async tipo => {
  render(tipo === "cobro"
    ? <DialogCobroLoteDatos {...datos} formaPago="03" onFormaPago={vi.fn()} />
    : <DialogPagoLoteDatos {...datos} metodo="Transferencia" onMetodo={vi.fn()} proveedorOrigen="Nacional" requiereCuenta />);
  expect(await screen.findByText("Principal — Banco · •2222 (MXN)")).toBeVisible();
  expect(screen.queryByText(/123456/)).toBeNull();
  if (tipo === "pago") {
    fireEvent.change(screen.getByRole("textbox", { name: "Fecha del pago" }), { target: { value: "21/10/2026" } });
    expect(datos.onFecha).toHaveBeenCalledWith("2026-10-21");
  }
});
