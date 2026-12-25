import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EjecutarPagoDialog, type FormPago } from "@/features/tesoreria/routes/_sections/EjecutarPagoDialog";
import type { FacturaProgramable } from "@/features/tesoreria/domain/pagosProgramados";
import type { CuentaBancaria } from "@/features/tesoreria/services";

const factura = {
  factura_id: "f1",
  proveedor_nombre: "Naviera SA",
  saldo: 5000,
  moneda: "USD",
} as unknown as FacturaProgramable;

const cuentas = [
  { id: "c1", banco: "BBVA", alias: "Dólares", moneda: "USD" } as unknown as CuentaBancaria,
];

const form: FormPago = {
  cuentaBancariaId: "c1",
  fecha: "2026-08-10",
  monto: 2500.5,
  metodoPago: "Transferencia",
  referencia: "",
  tipoCambio: 20,
};

function renderDialog(overrides: Partial<FormPago> = {}) {
  const onEjecutar = vi.fn();
  render(
    <EjecutarPagoDialog
      facturaPago={factura}
      onClose={() => {}}
      cuentasCompatibles={cuentas}
      consultaCuentas={{ isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }}
      form={{ ...form, ...overrides }}
      setField={vi.fn()}
      onEjecutar={onEjecutar}
      isPending={false}
    />,
  );
  return { onEjecutar };
}

describe("<EjecutarPagoDialog /> teclado y dinero", () => {
  it("el monto se muestra formateado con la moneda de la factura", () => {
    renderDialog();
    const input = screen.getByLabelText("Monto *");
    expect(input).toHaveValue("2,500.5");
    expect(input).toHaveAttribute("inputmode", "decimal");
  });

  it("se puede vaciar el monto sin que reaparezca el 0", () => {
    renderDialog();
    const input = screen.getByLabelText("Monto *");
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");
  });

  it("enviar el formulario ejecuta el pago cuando los datos están completos", () => {
    const { onEjecutar } = renderDialog();
    fireEvent.submit(screen.getByLabelText("Referencia").closest("form")!);
    expect(onEjecutar).toHaveBeenCalledTimes(1);
  });

  it("enviar el formulario no ejecuta el pago si el monto es cero", () => {
    const { onEjecutar } = renderDialog({ monto: 0 });
    fireEvent.submit(screen.getByLabelText("Referencia").closest("form")!);
    expect(onEjecutar).not.toHaveBeenCalled();
  });

  it("propaga el cambio de fecha al formulario", () => {
    const setField = vi.fn();
    render(
      <EjecutarPagoDialog
        facturaPago={factura}
        onClose={() => {}}
        cuentasCompatibles={cuentas}
        consultaCuentas={{ isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }}
        form={form}
        setField={setField}
        onEjecutar={vi.fn()}
        isPending={false}
      />,
    );
    const fecha = screen.getByLabelText("Fecha *");
    fireEvent.change(fecha, { target: { value: "09/08/2026" } });
    fireEvent.blur(fecha);
    expect(setField).toHaveBeenCalledWith("fecha", "2026-08-09");
  });

});
