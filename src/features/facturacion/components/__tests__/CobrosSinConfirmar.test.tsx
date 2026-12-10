import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { entornoIntentoCobro } from "../../hooks/__tests__/entornoIntentoCobro";
import { abrirIntentoCobro, listarCobrosPendientes } from "../../domain/intentoCobro";
import { cobrarFactura, cobrarLote, recuperarCobro } from "../../application/registrarCobro";
import { CobrosSinConfirmar } from "../CobrosSinConfirmar";

const m = vi.hoisted(() => ({ pago: vi.fn(), lote: vi.fn(), ok: vi.fn(), error: vi.fn() }));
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
  fireEvent.click(screen.getByRole("button", { name: "Recuperar cobro" }));
}
beforeEach(() => {
  entornoIntentoCobro();
  Object.values(m).forEach(mock => mock.mockReset());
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
