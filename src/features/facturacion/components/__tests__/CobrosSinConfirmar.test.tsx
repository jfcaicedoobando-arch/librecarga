import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { entornoIntentoCobro } from "../../hooks/__tests__/entornoIntentoCobro";
import { abrirIntentoCobro, listarCobrosPendientes } from "../../domain/intentoCobro";
import { cobrarFactura, cobrarLote, recuperarCobro } from "../../application/registrarCobro";
import { clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";
import { CobrosSinConfirmar } from "../CobrosSinConfirmar";

const m = vi.hoisted(() => ({ destinos: vi.fn(), pago: vi.fn(), lote: vi.fn(), ok: vi.fn(), error: vi.fn() }));
vi.mock("../../services/destinosCobros", () => ({ destinosCobros: m.destinos }));
vi.mock("../../services/pagos", () => ({ registrarPagoFactura: m.pago }));
vi.mock("../../services/pagoClienteLote", () => ({ registrarPagoClienteLote: m.lote }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: m.ok, notifyError: m.error }));
const base = { moneda: "MXN" as const, forma_pago: "03", referencia: "SPEI-01", fecha_pago: "2026-12-09",
  cuenta_bancaria_id: "cuenta", notas: "Depósito RF" };
const pago = { ...base, factura_id: "f1", monto: 116, tipo_cambio: 1, monto_aplicado_factura: 116 };
const lote = { ...base, cliente_id: "c1", importe_recibido: 116, request_id: "28000000-0000-4000-8000-000000000089",
  renglones: [{ factura_id: "a", monto: 60 }, { factura_id: "b", monto: 56 }] };
function montar() {
  const qc = new QueryClient();
  render(<QueryClientProvider client={qc}><CobrosSinConfirmar permiteLote /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /^Recuperar cobro/ }));
}
beforeEach(() => {
  entornoIntentoCobro();
  Object.values(m).forEach(mock => mock.mockReset());
  m.destinos.mockResolvedValue([]);
});

it("RF-001 recupera el importe total aunque la factura ya no aparezca en cartera", async () => {
  m.pago.mockRejectedValueOnce(new TypeError("sin respuesta")).mockResolvedValue({ pagoId: "p1", reintento: true });
  await expect(cobrarFactura(abrirIntentoCobro("individual", "f1"), pago)).rejects.toThrow();
  const [pendiente] = listarCobrosPendientes();
  montar();
  await waitFor(() => expect(m.ok).toHaveBeenCalledOnce());
  expect(m.pago.mock.calls[1][0]).toMatchObject({ ...pago, client_request_id: m.pago.mock.calls[0][0].client_request_id });
  expect(listarCobrosPendientes()).toHaveLength(0);
  await expect(recuperarCobro(pendiente)).rejects.toThrow(/resolvió/);
  expect(m.pago).toHaveBeenCalledTimes(2);
});

it("RF-001 una edición del reparto no sustituye el intento incierto y recuperar manda el original", async () => {
  m.lote.mockRejectedValueOnce(new TypeError("sin respuesta")).mockResolvedValue({ lote_id: "l1", monto_total: 116,
    pagos: [{ factura_id: "a", pago_id: "p1" }, { factura_id: "b", pago_id: "p2" }] });
  await expect(cobrarLote(abrirIntentoCobro("lote", "c1"), lote)).rejects.toThrow();
  const cambiado = { ...lote, renglones: [{ factura_id: "a", monto: 50 }, { factura_id: "b", monto: 66 }] };
  await expect(cobrarLote(abrirIntentoCobro("lote", "c1"), cambiado)).rejects.toThrow(/Recuperar cobro/);
  expect(m.lote).toHaveBeenCalledOnce();
  montar();
  await waitFor(() => expect(m.ok).toHaveBeenCalledOnce());
  expect(m.lote.mock.calls[1][0]).toMatchObject(lote);
  expect(listarCobrosPendientes()).toHaveLength(0);
});

it("una respuesta sin id conserva el intento y una baja confirmada lo cierra sin éxito falso", async () => {
  m.pago.mockResolvedValueOnce({ pagoId: null }).mockRejectedValue({ code: "22023", message: "LC_COBRO_REVERTIDO: anulado" });
  await expect(cobrarFactura(abrirIntentoCobro("individual", "f1"), pago)).rejects.toThrow(/confirmó/);
  montar();
  await waitFor(() => expect(m.error).toHaveBeenCalledOnce());
  expect(m.ok).not.toHaveBeenCalled();
  expect(listarCobrosPendientes()).toHaveLength(0);
});

it("F116-004 recupera el lote tras un timeout y permite corregir la cuenta en otra divisa", async () => {
  const error = { code: "P0001", message: "LC_COBRO_LOTE_CUENTA_DIVISA: La cuenta está en USD y el cobro en MXN." };
  m.lote.mockRejectedValueOnce(new TypeError("sin respuesta")).mockRejectedValueOnce(error)
    .mockResolvedValue({ lote_id: "l2", monto_total: 116,
      pagos: [{ factura_id: "a", pago_id: "p1" }, { factura_id: "b", pago_id: "p2" }] });
  await expect(cobrarLote(abrirIntentoCobro("lote", "c1"), lote)).rejects.toThrow();
  montar();
  await waitFor(() => expect(m.error).toHaveBeenCalledOnce());
  expect(listarCobrosPendientes()).toHaveLength(0);
  const correccion = { ...lote, cuenta_bancaria_id: "cuenta-mxn", request_id: crypto.randomUUID() };
  await act(async () => {
    expect(await cobrarLote(abrirIntentoCobro("lote", "c1"), correccion)).toMatchObject({ lote_id: "l2" });
  });
  expect(m.lote.mock.calls[1][0].request_id).toBe(lote.request_id);
  expect(m.lote.mock.calls[2][0]).toMatchObject(correccion);
});

it("F116-003 al volver a entrar recupera el lote con el mismo reparto en distinto orden", async () => {
  m.lote.mockRejectedValueOnce(new TypeError("timeout")).mockResolvedValue({ lote_id: "l1", monto_total: 116,
    pagos: [{ factura_id: "a", pago_id: "p1" }, { factura_id: "b", pago_id: "p2" }] });
  await expect(cobrarLote(abrirIntentoCobro("lote", "c1"), lote)).rejects.toThrow();
  clearSessionBrowserState();
  const corregido = { ...lote, request_id: crypto.randomUUID(), renglones: [...lote.renglones].reverse() };
  expect(await cobrarLote(abrirIntentoCobro("lote", "c1"), corregido)).toMatchObject({ lote_id: "l1", recuperado: true });
  expect(m.lote.mock.calls[1][0].request_id).toBe(lote.request_id);
  clearSessionBrowserState();
  expect(localStorage.length).toBe(0);
});

it("F116-007 dos cobros iguales se distinguen por folio, cliente y nombre accesible", async () => {
  m.pago.mockRejectedValue(new TypeError("sin respuesta"));
  for (const factura_id of ["f1", "f2"]) {
    await expect(cobrarFactura(abrirIntentoCobro("individual", factura_id), { ...pago, factura_id })).rejects.toThrow();
  }
  m.destinos.mockResolvedValue([
    { id: "f1", numero: "FA-31", cliente_nombre: "Cliente Norte" },
    { id: "f2", numero: "FA-32", cliente_nombre: "Cliente Sur" },
  ]);
  render(<QueryClientProvider client={new QueryClient()}><CobrosSinConfirmar permiteLote /></QueryClientProvider>);
  expect(await screen.findByRole("button", { name: /Recuperar cobro.*Cliente Norte.*FA-31/ })).toBeEnabled();
  expect(screen.getByRole("button", { name: /Recuperar cobro.*Cliente Sur.*FA-32/ })).toBeEnabled();
  expect(m.destinos).toHaveBeenCalledOnce();
  expect(m.destinos).toHaveBeenCalledWith(["f1", "f2"], expect.objectContaining({ userId: "u1", organizationId: "o1" }));
});

it("F116-009 un registro corrupto conserva su bloqueo y no oculta el lote recuperable", async () => {
  const corrupto = abrirIntentoCobro("individual", "f1")!;
  localStorage.setItem(corrupto.clave, "{");
  m.lote.mockRejectedValueOnce(new TypeError("timeout")).mockResolvedValue({ lote_id: "l1", monto_total: 116,
    pagos: [{ factura_id: "a", pago_id: "p1" }, { factura_id: "b", pago_id: "p2" }] });
  await expect(cobrarLote(abrirIntentoCobro("lote", "c1"), lote)).rejects.toThrow();
  montar();
  expect(screen.getByText(/No se pudieron leer todos los intentos/)).toBeVisible();
  await waitFor(() => expect(m.ok).toHaveBeenCalledOnce());
  expect(listarCobrosPendientes()).toHaveLength(0);
  expect(abrirIntentoCobro("individual", "f1")).toBeNull();
  expect(localStorage.getItem(corrupto.clave)).toBe("{");
});

it("F116-007 sin permiso de lote no carga identidades ni ofrece completar el depósito", async () => {
  m.lote.mockRejectedValueOnce(new TypeError("timeout"));
  await expect(cobrarLote(abrirIntentoCobro("lote", "c1"), lote)).rejects.toThrow();
  render(<QueryClientProvider client={new QueryClient()}><CobrosSinConfirmar permiteLote={false} /></QueryClientProvider>);
  expect(screen.getByText(/Solicita a Contabilidad/)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(m.destinos).not.toHaveBeenCalled();
});
