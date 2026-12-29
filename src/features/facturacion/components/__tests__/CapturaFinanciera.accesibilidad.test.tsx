import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DialogCobroLoteDatos } from "../DialogCobroLoteDatos";
import { NotaCreditoConceptosEditor } from "../detalle/NotaCreditoConceptosEditor";

vi.mock("@/features/configuracion", () => ({ useIvaFronteraHabilitada: () => false }));
vi.mock("@/features/facturacion/services/pagoClienteLote", () => ({ round2: (importe: number) => importe }));

describe("Etiquetas de captura financiera", () => {
  it("expone nombre y formato de fecha en cobro en lote", () => {
    const onFecha = vi.fn();
    render(<DialogCobroLoteDatos moneda="MXN" fecha="2026-11-01" onFecha={onFecha}
      total="100" onTotal={vi.fn()} saldoTotal={100} tcDof={null} formaPago="03" onFormaPago={vi.fn()}
      cuentaId="" onCuentaId={vi.fn()} cuentasMoneda={[]} referencia="" onReferencia={vi.fn()} />);
    const fecha = screen.getByRole("textbox", { name: "Fecha del cobro" });
    expect(fecha).toHaveAccessibleDescription(/Formato DD\/MM\/AAAA\./);
    expect(screen.getByLabelText("Forma de pago")).toHaveAccessibleDescription("Catálogo SAT");
    expect(screen.getByLabelText("Cuenta bancaria")).toHaveAccessibleDescription("Opcional");
    fireEvent.change(fecha, { target: { value: "04/11/2026" } });
    fireEvent.blur(fecha);
    expect(onFecha).toHaveBeenCalledWith("2026-11-04");
    fireEvent.change(fecha, { target: { value: "31/02/2026" } });
    fireEvent.blur(fecha);
    const ids = fecha.getAttribute("aria-describedby")?.split(" ");
    expect(ids).toHaveLength(2);
    expect(document.querySelectorAll("#cobro-lote-fecha-error")).toHaveLength(1);
    expect(fecha).toHaveAccessibleDescription(/fecha inválida.*formato dd\/mm\/aaaa/i);
  });

  it("distingue EUR sin publicación, carga y fallo final y permite consultar de nuevo la fecha", () => {
    const refetch = vi.fn();
    const props = { moneda: "EUR", fecha: "2026-11-01", onFecha: vi.fn(), total: "100", onTotal: vi.fn(),
      saldoTotal: 100, tcDof: { usdMxn: 20, eurMxn: null, fecha: "2026-10-30" }, formaPago: "03", onFormaPago: vi.fn(),
      cuentaId: "", onCuentaId: vi.fn(), cuentasMoneda: [], referencia: "EUR-100", onReferencia: vi.fn() };
    const estado = { isFetching: true, isError: false, refetch };
    const view = render(<DialogCobroLoteDatos {...props} consultaTc={estado} />);
    expect(screen.getByText(/Consultando el tipo de cambio de EUR/)).toBeVisible();
    view.rerender(<DialogCobroLoteDatos {...props} consultaTc={{ ...estado, isFetching: false }} />);
    expect(screen.getByText(/Sin tipo de cambio de EUR disponible/)).toBeVisible();
    view.rerender(<DialogCobroLoteDatos {...props} consultaTc={{ ...estado, isFetching: false, isError: true }} />);
    expect(screen.getByText(/No se pudo consultar el tipo de cambio de EUR/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar tipo de cambio" }));
    expect(refetch).toHaveBeenCalledOnce();
    view.rerender(<DialogCobroLoteDatos {...props} tcDof={{ ...props.tcDof, eurMxn: 22 }} />);
    expect(screen.getByText(/TC Banxico EUR 22 .*30\/10\/2026/)).toBeVisible();
    expect(screen.getByLabelText("Referencia bancaria")).toHaveValue("EUR-100");
  });

  it("distingue los controles de cada renglón de la nota de crédito", () => {
    const onRemove = vi.fn();
    render(<NotaCreditoConceptosEditor conceptos={[
      { descripcion: "Flete", cantidad: 1, precio_unitario: 100, tasa_iva: 0, tipo_iva: "tasa_0" },
      { descripcion: "Maniobras", cantidad: 1, precio_unitario: 200, tasa_iva: 0, tipo_iva: "tasa_0" },
    ]} monedaFactura="MXN" onAdd={vi.fn()} onUpdate={vi.fn()} onRemove={onRemove} />);
    const primerConcepto = within(screen.getByRole("group", { name: "Concepto 1" }));
    const segundoConcepto = within(screen.getByRole("group", { name: "Concepto 2" }));
    expect(primerConcepto.getByRole("textbox", { name: "Descripción del concepto 1" })).toHaveValue("Flete");
    expect(segundoConcepto.getByRole("textbox", { name: "Descripción del concepto 2" })).toHaveValue("Maniobras");
    fireEvent.click(segundoConcepto.getByRole("button", { name: "Eliminar concepto 2" }));
    expect(onRemove).toHaveBeenCalledWith(1);
  });
});
