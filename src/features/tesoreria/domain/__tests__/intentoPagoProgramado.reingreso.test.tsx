import { expect, it } from "vitest";
import { getAuthSnapshot, setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";
import {
  claveIntentoPago, iniciarIntentoPago, leerIntentoPago, terminarIntentoPago,
} from "../intentoPagoProgramado";

it("F116-003: al borrar la sesión se descarta la captura privada del pago programado y la misma captura recupera el UUID", async () => {
  const sesionAnterior = getAuthSnapshot();
  const bloqueoAnterior = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", { configurable: true, value: {
    request: (_clave: string, fn: () => unknown) => Promise.resolve().then(fn),
  } });
  setAuthSnapshot({ userId: "tesorero-privado", organizationId: "org-privada", organizationName: null,
    email: null, role: "tesorero", effectiveRole: "tesorero" });
  localStorage.clear();
  try {
    const clave = claveIntentoPago("factura-privada") ?? "";
    const form = { cuentaBancariaId: "cuenta-privada", fecha: "2026-12-10", monto: 100,
      metodoPago: "Transferencia", referencia: "REF-privada", tipoCambio: null };
    const enviado = await iniciarIntentoPago(clave, form, null, "MXN");
    clearSessionBrowserState();
    expect(leerIntentoPago(clave)).toBeNull();
    expect(localStorage.length).toBe(1);
    const marcador = localStorage.key(0) ?? "";
    expect(marcador).toMatch(/^lc:intento:v1:[a-f0-9]{64}$/);
    expect(localStorage.getItem(marcador)).toBe(enviado.requestId);
    const reintento = await iniciarIntentoPago(clave, { ...form }, null, "MXN");
    expect(reintento.requestId).toBe(enviado.requestId);
    await terminarIntentoPago(clave, reintento.requestId, true);
    clearSessionBrowserState();
    expect(localStorage.length).toBe(0);
    const nuevo = await iniciarIntentoPago(clave, form, null, "MXN");
    expect(nuevo.requestId).not.toBe(enviado.requestId);
  } finally {
    localStorage.clear();
    setAuthSnapshot(sesionAnterior);
    if (bloqueoAnterior) Object.defineProperty(navigator, "locks", bloqueoAnterior);
    else Reflect.deleteProperty(navigator, "locks");
  }
});
