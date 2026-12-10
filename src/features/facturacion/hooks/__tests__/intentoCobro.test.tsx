import { describe, it, expect, vi, beforeEach } from "vitest";
import { abrirIntentoCobro, ejecutarIntentoCobro } from "../../domain/intentoCobro";
import { entornoIntentoCobro, sesionDeCobro } from "./entornoIntentoCobro";
import { clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";
import { safeLocalStorage } from "@/lib/browserStorage";

const abrir = () => abrirIntentoCobro("individual", "f1");
const propuesto = "28000000-0000-4000-8000-000000000098";
const contenido = { tipo: "individual" as const, fecha_pago: "2026-12-10", moneda: "MXN" as "MXN" | "EUR",
  forma_pago: "03", referencia: "SPEI-143231", notas: "Texto privado", cuenta_bancaria_id: null,
  factura_id: "f1", monto: 15, tipo_cambio: 1, monto_aplicado_factura: 15 };
const intento = (enviar: (id: string) => Promise<string>, captura = contenido) => ({
  destino: "f1", contenido: captura, enviar, propuesto,
});
const ok = async (id: string) => id;
const incierto = async () => { throw new TypeError("Se perdió la respuesta"); };

beforeEach(entornoIntentoCobro);

describe("RF-001 recuperación de cobros por organización y depósito", () => {
  it("tras recarga reusa la llave incierta, y descarta los datos al confirmar", async () => {
    const a = abrir();
    await expect(ejecutarIntentoCobro(a, intento(incierto))).rejects.toThrow(/respuesta/);
    const guardado = safeLocalStorage.getItem(a!.clave);
    expect(guardado).toContain(propuesto);
    expect(guardado).toContain("SPEI-143231");
    const r = await ejecutarIntentoCobro(abrir(), { ...intento(ok), propuesto: crypto.randomUUID() });
    expect(r).toEqual({ recuperado: true, resultado: propuesto });
    expect(abrir()?.pendiente).toBe(false);
    expect(safeLocalStorage.getItem(a!.clave)).not.toMatch(/SPEI-143231|Texto privado|MXN/);
    const nuevo = await ejecutarIntentoCobro(abrir(), intento(ok));
    expect(nuevo.recuperado).toBe(false);
    expect(nuevo.resultado).not.toBe(propuesto);
  });

  it("serializa dos pestañas y la captura obsoleta no registra otro depósito", async () => {
    const enviar = vi.fn(ok);
    const [uno, dos] = await Promise.allSettled([
      ejecutarIntentoCobro(abrir(), intento(enviar)),
      ejecutarIntentoCobro(abrir(), { ...intento(enviar), propuesto: crypto.randomUUID() }),
    ]);
    expect([uno.status, dos.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(enviar).toHaveBeenCalledOnce();
  });

  it("conserva la incertidumbre original tras rechazo de permisos al reintentar", async () => {
    await expect(ejecutarIntentoCobro(abrir(), intento(incierto))).rejects.toThrow();
    const denied = { code: "42501", message: "No autorizado" };
    await expect(ejecutarIntentoCobro(abrir(), intento(async () => { throw denied; }))).rejects.toEqual(denied);
    expect((await ejecutarIntentoCobro(abrir(), intento(ok))).recuperado).toBe(true);
  });

  it("conserva la confirmación previa cuando un nuevo cobro tiene rechazo definitivo", async () => {
    await ejecutarIntentoCobro(abrir(), intento(ok));
    const captura = abrir();
    const error = { code: "23514", message: "LC_COBRO_CUENTA_INACTIVA: inactiva" };
    await expect(ejecutarIntentoCobro(captura, intento(async () => { throw error; }))).rejects.toEqual(error);
    expect(abrir()?.confirmado).toBe(propuesto);
    expect(abrir()?.pendiente).toBe(false);
    expect((await ejecutarIntentoCobro(captura, intento(ok))).recuperado).toBe(false);
  });

  it("separa divisas y mantiene el identificador pendiente del primer intento", async () => {
    await expect(ejecutarIntentoCobro(abrir(), intento(incierto))).rejects.toThrow();
    await expect(ejecutarIntentoCobro(abrir(), intento(ok, { ...contenido, moneda: "EUR" }))).rejects.toThrow(/Recuperar cobro/);
    expect((await ejecutarIntentoCobro(abrir(), intento(ok))).resultado).toBe(propuesto);
  });

  it("aísla usuarios y organizaciones, revoca la pestaña anterior y limpia al salir", async () => {
    const anterior = abrir();
    await expect(ejecutarIntentoCobro(anterior, intento(incierto))).rejects.toThrow();
    sesionDeCobro("u1", "o2");
    expect(abrir()?.pendiente).toBe(false);
    const enviar = vi.fn(ok);
    await expect(ejecutarIntentoCobro(anterior, intento(enviar))).rejects.toThrow(/organización/);
    expect(enviar).not.toHaveBeenCalled();
    sesionDeCobro("u2", "o1");
    expect(abrir()?.pendiente).toBe(false);
    clearSessionBrowserState();
    expect(safeLocalStorage.getItem(anterior!.clave)).toBeNull();
  });

  it("si la lectura falla no sobrescribe el cobro incierto ni manda otra solicitud", async () => {
    await expect(ejecutarIntentoCobro(abrir(), intento(incierto))).rejects.toThrow(/Recuperar cobro/);
    const a = abrir();
    const previo = safeLocalStorage.getItem(a!.clave);
    const enviar = vi.fn(ok);
    const mock = vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new Error("Lectura denegada"); });
    try { await expect(ejecutarIntentoCobro(a, intento(enviar))).rejects.toThrow(/historial/); }
    finally { mock.mockRestore(); }
    expect(enviar).not.toHaveBeenCalled();
    expect(safeLocalStorage.getItem(a!.clave)).toBe(previo);
  });

  it("detiene la escritura ante un registro corrupto o un almacenamiento no disponible", async () => {
    const a = abrir();
    const enviar = vi.fn(ok);
    safeLocalStorage.setItem(a!.clave, "{");
    await expect(ejecutarIntentoCobro(a, intento(enviar))).rejects.toThrow(/historial/);
    safeLocalStorage.removeItem(a!.clave);
    const mock = vi.spyOn(safeLocalStorage, "setItem").mockImplementation(() => undefined);
    try { await expect(ejecutarIntentoCobro(a, intento(enviar))).rejects.toThrow(/almacenamiento/); }
    finally { mock.mockRestore(); }
    expect(enviar).not.toHaveBeenCalled();
  });
});
