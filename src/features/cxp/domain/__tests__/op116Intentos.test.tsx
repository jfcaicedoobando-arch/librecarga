import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";
import {
  claveIntentoPago, iniciarIntentoPago, leerIntentoPago, terminarIntentoPago,
} from "@/features/tesoreria/domain/intentoPagoProgramado";
import { conIntentoPagoLote } from "../intentoPagoLote";
import type { RegistrarPagoLoteInput } from "../../services/pagoProveedorLote";

function sesion(organizationId = "org-privada") {
  setAuthSnapshot({ userId: "tesorero-privado", organizationId, organizationName: null,
    email: null, role: "tesorero", effectiveRole: "tesorero" });
}
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "locks", { configurable: true, value: {
    request: (_clave: string, fn: () => unknown) => Promise.resolve().then(fn),
  } });
  sesion();
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

function lote(): RegistrarPagoLoteInput {
  return { proveedor_id: "proveedor-privado", cuenta_bancaria_id: "cuenta-privada", referencia: "REF-privada",
    fecha_pago: "2026-12-10", moneda: "MXN", metodo_pago: "Transferencia", importe_recibido: 100,
    renglones: [{ factura_id: "fac-A", monto: 75 }, { factura_id: "fac-B", monto: 25 }], request_id: crypto.randomUUID() };
}
function comprobarMarcador(id: string) {
  expect(localStorage.length).toBe(1);
  const key = localStorage.key(0) ?? "";
  expect(key).toMatch(/^lc:intento:v1:[a-f0-9]{64}$/);
  expect(localStorage.getItem(key)).toBe(id);
}

it("OP116-009: respuesta perdida, cierre y recaptura con el reparto reordenado producen un solo lote", async () => {
  const inicial = lote();
  const registros = new Set<string>();
  const enviar = vi.fn(async (pago: RegistrarPagoLoteInput) => {
    registros.add(pago.request_id ?? "");
    return "lote";
  });
  enviar.mockImplementationOnce(async (pago) => {
    registros.add(pago.request_id ?? "");
    throw new Error("Sin acuse");
  });
  await expect(conIntentoPagoLote(inicial, enviar)).rejects.toThrow("Sin acuse");
  clearSessionBrowserState();
  comprobarMarcador(inicial.request_id ?? "");
  const recaptura = { ...lote(), tipo_cambio_usd: null, notas: "", importe_recibido: 100.001 };
  recaptura.renglones[1].monto = 25.001;
  await conIntentoPagoLote({ ...recaptura, renglones: recaptura.renglones.reverse() }, enviar);
  expect([...registros]).toEqual([inicial.request_id]);
  expect(localStorage.length).toBe(0);
  await conIntentoPagoLote(lote(), enviar);
  expect(registros.size).toBe(2);
});

it("OP116-009: el marcador del intento ambiguo no se reutiliza en otra organización", async () => {
  const inicial = lote();
  const enviar = vi.fn(async (pago: RegistrarPagoLoteInput) => pago.request_id ?? "");
  enviar.mockRejectedValueOnce(new Error("timeout"));
  await expect(conIntentoPagoLote(inicial, enviar)).rejects.toThrow();
  sesion("otra-org");
  const otro = lote();
  expect(await conIntentoPagoLote(otro, enviar)).toBe(otro.request_id);
  sesion();
  expect(await conIntentoPagoLote(lote(), enviar)).toBe(inicial.request_id);
});

it("OP116-009: el rechazo confirmado no bloquea una captura nueva, la ausencia de acuse conserva la llave", async () => {
  const envio = vi.fn(async () => "");
  envio.mockRejectedValueOnce({ code: "P0001", message: "LC_LOTE_CUENTA_INACTIVA: revisión" });
  await expect(conIntentoPagoLote(lote(), envio)).rejects.toMatchObject({ code: "P0001" });
  expect(localStorage.length).toBe(0);
  const inicial = lote();
  await expect(conIntentoPagoLote(inicial, envio)).rejects.toThrow("no confirmó el lote");
  comprobarMarcador(inicial.request_id ?? "");
});

it("F116-003: al borrar la sesión se descarta la captura privada del pago programado y la misma captura recupera el UUID", async () => {
  const clave = claveIntentoPago("factura-privada") ?? "";
  const form = { cuentaBancariaId: "cuenta-privada", fecha: "2026-12-10", monto: 100,
    metodoPago: "Transferencia", referencia: "REF-privada", tipoCambio: null };
  const enviado = await iniciarIntentoPago(clave, form, null, "MXN");
  clearSessionBrowserState();
  expect(leerIntentoPago(clave)).toBeNull();
  comprobarMarcador(enviado.requestId);
  const reintento = await iniciarIntentoPago(clave, { ...form }, null, "MXN");
  expect(reintento.requestId).toBe(enviado.requestId);
  await terminarIntentoPago(clave, reintento.requestId, true);
  clearSessionBrowserState();
  expect(localStorage.length).toBe(0);
  const nuevo = await iniciarIntentoPago(clave, form, null, "MXN");
  expect(nuevo.requestId).not.toBe(enviado.requestId);
});
