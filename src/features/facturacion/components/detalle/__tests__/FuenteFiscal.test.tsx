import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SeguimientoFiscal, VigenciaFactura, sinFechaFiscal } from "../FuenteFiscal";

it("separa la vigencia de la factura de la del REP y nunca sustituye la fecha de verificación por la de pago", () => {
  const factura = { uuid_fiscal: "original", uuid_estatus_sat: null, uuid_verificado_fecha: null };
  const { rerender } = render(<VigenciaFactura factura={factura} />);
  expect(screen.getByText(sinFechaFiscal)).toBeVisible();
  expect(screen.getByText(/Vigencia sin confirmar/)).toBeVisible();
  rerender(<VigenciaFactura factura={{ ...factura, uuid_estatus_sat: "Vigente", uuid_verificado_fecha: "ilegible" }} />);
  expect(screen.getByText(sinFechaFiscal)).toBeVisible();
  expect(screen.getByText(/CFDI de la factura/)).toHaveTextContent("Vigencia sin confirmar");
  rerender(<VigenciaFactura factura={{ ...factura, uuid_estatus_sat: "Cancelado", uuid_verificado_fecha: "2026-12-28T23:03:00+00:00" }} />);
  expect(screen.getByText(/Consulta al SAT registrada/)).toHaveTextContent(/28.12.2026.*17:03/);
  expect(screen.getByText(/CFDI de la factura/)).toHaveTextContent("Cancelado");
  expect(screen.queryByText(sinFechaFiscal)).toBeNull();
});

it.each([["cancelando", "Pendiente de confirmación"], ["rechazada", "Sin cancelación confirmada"],
  ["finalizada", "Guardado en el historial"]] as const)("AG04 separa la fase %s del cobro y el acuse", (fase, acuse) => {
  render(<SeguimientoFiscal vista={{ fase, original: "origen", sustituto: "nuevo", revision: "r",
    factura: "F1034", anterior: 23144.70, recibido: 23141.03, moneda: "MXN", aplicado: 1356.45, divisa: "USD",
    fecha: "2026-08-14", saldo: 0, equivalencia: 0.0586166649, parcialidad: 1 }} />);
  expect(screen.getByText("REP sustituto · Timbrado")).toBeVisible();
  expect(screen.getByText(/Acuse de cancelación/)).toHaveTextContent(acuse);
  if (fase === "finalizada") expect(screen.queryByText(/sin fecha de verificación/)).toBeNull();
  else expect(screen.getByText(/Registro local/)).toHaveTextContent(sinFechaFiscal);
  expect(screen.getByText(/Cobro registrado/)).toHaveTextContent("Revisa la conciliación");
});
