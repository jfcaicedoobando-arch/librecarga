import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";
import { DetallePagoSheet } from "../DetallePagoSheet";
import { HistorialBancario } from "../HistorialBancario";

const leer = vi.hoisted(() => vi.fn());
const fecha = "2026-08-28";
const movimiento = { id: "apunte", fecha, concepto: "Transferencia", cargo: 20,
  estado_conciliacion: "Conciliado", cuenta_bancaria_id: "cuenta", pago_proveedor_id: "pago" };
const href = "/tesoreria/conciliacion?cuenta=cuenta&mes=2026-08&linea=linea";
vi.mock("../../hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: leer }));
vi.mock("../../hooks/useRevisionMes", () => ({ useApuntesHistorialBancario: () => ({
  data: [movimiento, { ...movimiento, id: "ajeno", pago_proveedor_id: "no-corresponde" },
    { id: "evergreen", abono: 63000, concepto: "BBVA 9430", reintegroConciliado: true },
    { id: "quimcelt", abono: 63220, concepto: "848 y 957", repAgrupado: { folio: "P241" } }],
}) }));
vi.mock("../../hooks/usePagoDetalle", () => ({ usePagoDetalle: () => ({ data: {
  tipo: "pago", pago: { tipo: "pago", fecha, moneda: "MXN", monto: 20, cuenta_bancaria_id: "cuenta" },
  movimiento, aplicaciones: [{ documento_id: "doc", documento_tipo: "proveedor", folio: "FP-TEST",
    total: 20, pagado: 20, moneda: "MXN", monto_aplicado: 20 }],
} }) }));

function mostrar(desdeAuxiliar = false) {
  const cerrar = vi.fn();
  render(<MemoryRouter><DetallePagoSheet ref_pago={{ tipo: "pago", id: "pago" }}
    desdeAuxiliar={desdeAuxiliar} onOpenChange={cerrar} /></MemoryRouter>);
  return cerrar;
}

it("abre la evidencia del apunte correcto y permite volver sin cambiar el filtro del auxiliar", () => {
  leer.mockReturnValue({ data: new Map([["apunte", { estado: "vinculado", href }]]) });
  const cerrar = mostrar(true);
  expect(leer).toHaveBeenCalledWith(["apunte"]);
  expect(screen.getByText("Vinculado al PDF")).toBeVisible();
  expect(screen.getByRole("link", { name: "Ver evidencia bancaria" })).toHaveAttribute("href", href);
  expect(screen.getByRole("link", { name: "FP-TEST" })).toHaveAttribute("href", "/compras/facturas/doc?tab=pagos");
  fireEvent.click(screen.getByRole("link", { name: "Ver evidencia bancaria" }));
  expect(cerrar).toHaveBeenCalledWith(false);
  cerrar.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Volver al auxiliar" }));
  expect(cerrar).toHaveBeenCalledWith(false);
});

it.each([
  [{ isFetching: true }, "Consultando evidencia…"],
  [{ isError: true }, "Evidencia bancaria no disponible"],
  [{ data: new Map([["apunte", { estado: "parcial" }]]) }, "Vínculo parcial al PDF"],
  [{ data: new Map() }, "Registrado"],
] as const)("distingue el estado del movimiento con periodo real (%s)", (resultado, texto) => {
  leer.mockReturnValue(resultado);
  mostrar();
  expect(screen.getByText(texto)).toBeVisible();
  expect(screen.getByRole("link", { name: "Ver en el auxiliar" })).toHaveAttribute(
    "href", "/tesoreria/estado-cuenta?cuenta=cuenta&mes=2026-08",
  );
});

it.each([
  ["quimcelt", 63220, "Cobrado · REP P241"],
  ["evergreen", 63000, "Reintegro conciliado"],
] as const)("identifica el vínculo bancario de %s sin pedir otro pago ni cambiar la nota anterior", (id, importe, etiqueta) => {
  const vinculo = { id: "v", movimiento: id, importe, motivo: "SPEI" };
  render(<MemoryRouter><HistorialBancario cuenta="cuenta" movimientos={[]} moneda="MXN" linea={{
    id: "linea", fecha, referencia: "SPEI", concepto: "Depósito", importe, archivo: "banco.pdf",
    saldo: null, ocurrencia: 1, revision: null, vinculos: [vinculo], historial: [{
      ...vinculo, fecha, referencia: "SPEI", autor: "u", creado: fecha, reverso: null, cobros: [],
    }],
  }} /></MemoryRouter>);
  expect(screen.getByText("Vínculo bancario confirmado en LibreCarga")).toBeVisible();
  expect(screen.getByText(etiqueta)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Ver pago" })).toBeNull();
});

it("permite abrir desde la evidencia sólo el pago del vínculo activo", () => {
  leer.mockReturnValue({ data: new Map() });
  const vinculo = { id: "v", movimiento: "apunte", importe: 20, motivo: "Orden de prueba" };
  render(<MemoryRouter><HistorialBancario cuenta="cuenta" movimientos={[]} moneda="MXN" linea={{
    id: "linea", fecha, referencia: "TEST", concepto: "Prueba", importe: -20, archivo: "banco.pdf",
    saldo: null, ocurrencia: 1, revision: null, vinculos: [vinculo], historial: [{
      ...vinculo, fecha, referencia: "TEST", autor: "u", creado: fecha, reverso: null, cobros: [],
    }],
  }} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Ver pago" }));
  expect(screen.getByRole("link", { name: "FP-TEST" })).toBeVisible();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});
