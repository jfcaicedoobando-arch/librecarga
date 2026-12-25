import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportacionRevisionDialog } from "../ImportacionRevisionDialog";
import { clasificarRevisionImportacion } from "../../domain/import/revisionImportacion";
import type { ImportacionPendiente } from "../../hooks/useImportarEstadoCuenta";
const fila = { fecha: "2026-10-03", concepto: "Depósito proveedor", referencia: "R-123", cargo: 0, abono: 25, saldo: 100, hash_dedupe: "banco" };
const revision: ImportacionPendiente = { archivo: "movimientos.csv", cuenta: { id: "cta", alias: "Operativa", banco: "Banorte", moneda: "MXN" }, movimientos: [fila], sinImporte: 1,
  resumen: clasificarRevisionImportacion([fila], new Set(), [{ id: "e1", cuenta_bancaria_id: "cta",
    hash_dedupe: "cobro-p1", pago_factura_id: "p1", fecha: fila.fecha, cargo: 0, abono: 25,
    pago_proveedor_id: null, estado_conciliacion: "Conciliado", referencia: null }]) };
describe("Revisión de archivo bancario", () => {
  it.each([
    { pago_proveedor_id: "p1", pago_proveedor_lote_id: null, texto: "Pago a proveedor ya registrado" },
    { pago_proveedor_id: null, pago_proveedor_lote_id: "l1", texto: "Lote de pagos a proveedor registrado" },
  ])("identifica un egreso existente como $texto sin importar otro cargo", ({ texto, ...origen }) => {
    const cargo = { ...fila, cargo: 25, abono: 0, concepto: "Flete" };
    const espejo = { ...revision.resumen.filas[0].espejo!, ...origen, pago_factura_id: null, cargo: 25,
      abono: 0, referencia: cargo.referencia, hash_dedupe: "pago-e1" };
    const resumen = clasificarRevisionImportacion([cargo], new Set(), [espejo]);
    const confirmar = vi.fn();
    render(<ImportacionRevisionDialog revision={{ ...revision, movimientos: [cargo], resumen }}
      confirmando={false} onConfirm={confirmar} onCancel={vi.fn()} />);
    expect(screen.getByText(texto)).toBeVisible();
    expect(resumen.duplicadas).toBe(1);
    expect(resumen.nuevas).toBe(0);
    expect(confirmar).not.toHaveBeenCalled();
  });
  it("FIN116-004 no confirma una diferencia contra un cobro existente", () => {
    const confirmar = vi.fn();
    const movimientos = [{ ...fila, abono: 25.004 }];
    const espejo = revision.resumen.filas[0].espejo!;
    const resumen = clasificarRevisionImportacion(movimientos, new Set(), [espejo]);
    render(<ImportacionRevisionDialog
      revision={{ ...revision, movimientos, resumen }}
      confirmando={false} onConfirm={confirmar} onCancel={vi.fn()}
    />);
    expect(screen.getByRole("alert")).toHaveTextContent("difiere de un movimiento existente");
    fireEvent.click(screen.getByRole("checkbox", { name: /Revisé los decimales/ }));
    const boton = screen.getByRole("button", { name: "Confirmar importación" });
    expect(boton).toBeDisabled();
    fireEvent.click(boton);
    expect(confirmar).not.toHaveBeenCalled();
  });

  it("muestra archivo, destino, fechas, montos y exige reconocer el vínculo", () => {
    const confirmar = vi.fn();
    render(<ImportacionRevisionDialog revision={revision} confirmando={false} onConfirm={confirmar} onCancel={vi.fn()} />);
    expect(screen.getByText("movimientos.csv")).toBeVisible();
    expect(screen.getByText(/Banorte.*Operativa.*MXN/)).toBeVisible();
    expect(screen.getByText(/Fechas interpretadas:/)).toBeVisible();
    expect(screen.getByText(/Totales del archivo:/)).toHaveTextContent("25.00");
    expect(screen.getByText("Depósito proveedor")).toBeVisible();
    const button = screen.getByRole("button", { name: "Confirmar importación" });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Revisé las coincidencias/ }));
    expect(button).toBeEnabled(); fireEvent.click(button);
    expect(confirmar).toHaveBeenCalledTimes(1);
  });
  it("cancelar nunca llama a confirmar y un resumen actualizado exige revisión nueva", () => {
    const confirmar = vi.fn(); const cancelar = vi.fn();
    const { rerender } = render(<ImportacionRevisionDialog revision={revision} confirmando={false} onConfirm={confirmar} onCancel={cancelar} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Revisé las coincidencias/ }));
    rerender(<ImportacionRevisionDialog revision={{ ...revision }} confirmando={false} onConfirm={confirmar} onCancel={cancelar} />);
    expect(screen.getByRole("button", { name: "Confirmar importación" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(cancelar).toHaveBeenCalledTimes(1); expect(confirmar).not.toHaveBeenCalled();
  });
});

it("muestra y confirma explícitamente las fracciones de centavo del abono, saldo y total", () => {
  const confirmar = vi.fn();
  const movimientos = [
    { ...fila, abono: 0.004, saldo: 100.004 },
    { ...fila, hash_dedupe: "otro", abono: 0.005, saldo: 100.009 },
  ];
  const fracciones = { ...revision, movimientos, resumen: clasificarRevisionImportacion(movimientos, new Set(), []) };
  const { rerender } = render(<ImportacionRevisionDialog revision={fracciones} confirmando={false} onConfirm={confirmar} onCancel={vi.fn()} />);
  expect(screen.getByText("MXN 0.004")).toBeVisible();
  expect(screen.getByText("MXN 100.004")).toBeVisible();
  expect(screen.getByText(/Totales del archivo:/)).toHaveTextContent("MXN 0.009");
  const boton = screen.getByRole("button", { name: "Confirmar importación" });
  expect(boton).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Revisé los decimales adicionales/ }));
  fireEvent.click(boton);
  expect(confirmar).toHaveBeenCalledOnce();
  rerender(<ImportacionRevisionDialog revision={{ ...fracciones, archivo: "nuevo.csv" }} confirmando={false} onConfirm={confirmar} onCancel={vi.fn()} />);
  expect(boton).toBeDisabled();
});
