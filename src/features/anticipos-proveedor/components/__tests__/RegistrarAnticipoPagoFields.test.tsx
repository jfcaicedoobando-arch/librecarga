/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { RegistrarAnticipoPagoFields } from "../RegistrarAnticipoPagoFields";
import type { RegistrarAnticipoFormInput, RegistrarAnticipoFormValues } from "../registrarAnticipo.schema";

function Harness({ cuentaBancariaId = "" }: { cuentaBancariaId?: string }) {
  const { control, formState: { errors } } = useForm<RegistrarAnticipoFormInput, unknown, RegistrarAnticipoFormValues>({
    defaultValues: {
      proveedorId: "",
      monto: 0,
      moneda: "MXN",
      fechaAnticipo: "2026-11-01",
      metodoPago: "Transferencia",
      cuentaBancariaId,
    },
  });
  return (
    <RegistrarAnticipoPagoFields
      control={control}
      errors={errors}
      moneda="MXN"
      requiereCuenta
      cuentaBancariaId={cuentaBancariaId}
      cuentasDeMoneda={[{ id: "c1", alias: "BBVA", banco: "BBVA", moneda: "MXN" }]}
    />
  );
}

describe("RegistrarAnticipoPagoFields", () => {
  it("muestra el selector de cuenta con placeholder cuando cuentaBancariaId está vacío", () => {
    render(<Harness cuentaBancariaId="" />);
    expect(screen.getByRole("combobox", { name: /Cuenta bancaria/ })).toHaveTextContent(
      "Selecciona la cuenta de donde sale el dinero",
    );
  });

  it("muestra la cuenta seleccionada y el aviso cuando cuentaBancariaId tiene valor", () => {
    render(<Harness cuentaBancariaId="c1" />);
    expect(screen.getByRole("combobox", { name: /Cuenta bancaria/ })).toHaveTextContent("BBVA (MXN)");
    expect(screen.getByText(/Se registrará el cargo en el auxiliar/)).toBeInTheDocument();
  });
});
