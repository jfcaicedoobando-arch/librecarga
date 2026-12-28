import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogPagoLoteRenglones } from "../DialogPagoLoteRenglones";

it("muestra los resultados del reparto como previsiones antes de guardar", () => {
  render(<DialogPagoLoteRenglones moneda="MXN" onMontoChange={vi.fn()}
    facturas={[
      { factura_id: "f1", folio_proveedor: "A-20", fecha_vencimiento: null, saldo: 250 },
      { factura_id: "f2", folio_proveedor: "A-30", fecha_vencimiento: null, saldo: 250 },
    ]}
    renglones={[{ factura_id: "f1", monto: 250 }, { factura_id: "f2", monto: 20 }]}
  />);
  expect(screen.getByRole("columnheader", { name: "Saldo previsto" })).toBeInTheDocument();
  expect(screen.getByText("Quedará liquidada")).toBeInTheDocument();
  expect(screen.getByText("Pago parcial propuesto")).toBeInTheDocument();
});

it("distingue los folios completos y sus controles aunque coincidan los importes", () => {
  const onMontoChange = vi.fn();
  render(<DialogPagoLoteRenglones moneda="USD" onMontoChange={onMontoChange}
    facturas={[
      { factura_id: "f1", folio_proveedor: "DEBIT000123", fecha_vencimiento: null, saldo: 500 },
      { factura_id: "f2", folio_proveedor: "DEBIT000124", fecha_vencimiento: null, saldo: 500 },
      { factura_id: "f3", folio_proveedor: "AbC-005", fecha_vencimiento: null, saldo: 500, estado_aprobacion: "pendiente" },
    ]}
    renglones={[]}
  />);
  for (const folio of ["DEBIT000123", "DEBIT000124", "AbC-005"]) {
    expect(screen.getByText(folio)).toBeVisible();
    expect(screen.getByRole("textbox", { name: `Importe aplicado a ${folio}` })).toBeVisible();
  }
  expect(screen.getByRole("textbox", { name: "Importe aplicado a AbC-005" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Aplicar 100% a DEBIT000124" }));
  expect(onMontoChange).toHaveBeenCalledExactlyOnceWith("f2", 500);
});

it("conserva el enlace y la identificación por fila cuando no hay folio", () => {
  render(<MemoryRouter><DialogPagoLoteRenglones moneda="USD" onMontoChange={vi.fn()}
    facturas={[
      { factura_id: "f1", folio_proveedor: null, fecha_vencimiento: null, saldo: 100 },
      { factura_id: "f2", folio_proveedor: "  ", fecha_vencimiento: null, saldo: 100 },
    ]}
    renglones={[]}
  /></MemoryRouter>);
  for (const n of [1, 2]) {
    const identificador = `Factura ${n} · sin folio proveedor`;
    expect(screen.getByRole("link", { name: `Ver ${identificador} en otra pestaña` }))
      .toHaveAttribute("href", `/compras/facturas/f${n}`);
    expect(screen.getByRole("textbox", { name: `Importe aplicado a ${identificador}` })).toBeEnabled();
  }
});
