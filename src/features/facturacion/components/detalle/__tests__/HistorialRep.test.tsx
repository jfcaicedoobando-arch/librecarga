import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AccionesPagoFactura } from "../AccionesPagoFactura";

const { invoke, descargar, cfdi } = vi.hoisted(() => ({ invoke: vi.fn(), descargar: vi.fn(), cfdi: vi.fn() }));
vi.mock("../../../services/descargarCfdiFacturapi", () => ({ descargarCfdiFacturapi: cfdi }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: descargar }));
vi.mock("../SustituirRep", () => ({ SustituirRep: () => null }));

const original = "AA000000-0000-4000-8000-000000000001";
const vigente = "BB000000-0000-4000-8000-000000000002";
const pago = { id: "cc000000-0000-4000-8000-000000000003", fecha_pago: "2026-08-20", forma_pago: "03",
  monto: 116, monto_aplicado_factura: 116, moneda: "USD", estado_rep: "Timbrado", uuid_rep: vigente };
const registro = { original, cerrado: "2026-12-20T12:00:00Z", acuseVerificado: true,
  fiscal: { fecha: pago.fecha_pago, tipoCambio: 17, totalMxn: 1972, iva: 16, ivaMxn: 272 } };
const resultado = (historial: unknown) => ({ data: { pago: pago.id, vigente, historial }, error: null });

async function abrir() {
  render(<AccionesPagoFactura pago={pago} onCancelarRep={vi.fn()} onEliminar={vi.fn()} />);
  fireEvent.pointerDown(screen.getByRole("button", { name: "Más acciones del pago" }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByText("Historial del REP"));
}
beforeEach(() => { invoke.mockReset(); descargar.mockReset(); cfdi.mockReset(); });

it("separa los CFDI por UUID y conserva la descarga del acuse verificado", async () => {
  invoke.mockResolvedValueOnce(resultado(registro)).mockResolvedValueOnce(resultado({ ...registro, xml: "<Acuse/>" }));
  await abrir();
  expect(await screen.findByText(original)).toBeVisible();
  expect(screen.getByText(vigente)).toBeVisible();
  expect(screen.getByText("UUID vigente")).toBeVisible();
  expect([...screen.getByRole("dialog").querySelectorAll("dd")].map(d => d.textContent)).toEqual([original, vigente]);
  expect(screen.getByText(/Tipo de cambio fiscal.*17/)).toBeVisible();
  expect(screen.getByText(/IVA trasladado.*272/)).toBeVisible();
  expect(cfdi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Descargar XML del REP original" }));
  fireEvent.click(screen.getByRole("button", { name: "Descargar PDF del REP sustituto" }));
  expect(cfdi.mock.calls).toEqual([
    [{ pagoId: pago.id, tipo: "xml", uuidRep: original }],
    [{ pagoId: pago.id, tipo: "pdf", uuidRep: vigente }],
  ]);
  expect(descargar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Descargar acuse XML" }));
  await waitFor(() => expect(descargar).toHaveBeenCalledWith(expect.any(Blob), "Acuse_REP_" + original + ".xml"));
  const base = { pago_id: pago.id, uuid_actual: vigente, sustitucion: "historial" };
  expect(invoke.mock.calls.map(([, o]) => o.body)).toEqual([base, { ...base, acuse: true }]);
});

it("conserva los documentos cuando falta el acuse e impide descargar ese acuse", async () => {
  invoke.mockResolvedValueOnce(resultado({ ...registro, acuseVerificado: false, fiscal: null }));
  await abrir();
  expect(await screen.findByRole("alert")).toHaveTextContent("Falta verificar el acuse");
  expect(screen.getByText(original)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Descargar acuse XML" })).toBeNull();
  expect(screen.getByRole("button", { name: "Descargar XML del REP sustituto" })).toBeEnabled();
});

it("distingue un REP sin sustituciones de un fallo de lectura", async () => {
  invoke.mockResolvedValueOnce(resultado(null));
  await abrir();
  expect(await screen.findByText(/no tiene sustituciones finalizadas/)).toBeVisible();
});

it("descarta el historial de otro REP y permite cerrar el aviso con el teclado", async () => {
  invoke.mockResolvedValueOnce({ data: { ...resultado(registro).data, vigente: original } });
  await abrir();
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo verificar el historial");
  expect(screen.queryByText(original)).toBeNull();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(descargar).not.toHaveBeenCalled();
});

it("si cambia el original entre la consulta y la descarga, no entrega el XML", async () => {
  invoke.mockResolvedValueOnce(resultado(registro))
    .mockResolvedValueOnce(resultado({ ...registro, original: "DD000000-0000-4000-8000-000000000004", xml: "<Acuse/>" }));
  await abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Descargar acuse XML" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo verificar el acuse");
  expect(descargar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
