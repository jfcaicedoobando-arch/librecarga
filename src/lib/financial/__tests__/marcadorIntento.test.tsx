import { beforeEach, expect, it } from "vitest";
import { borrarMarcadorIntento, claveMarcadorIntento, guardarMarcadorIntento, leerMarcadorIntento } from "../marcadorIntento";
import { clearSessionBrowserState } from "@/lib/auth/clearSessionDrafts";

const contenido = { monto: 105, referencia: "Pago-Test-0932", cuenta: "B-01" };
beforeEach(() => { localStorage.clear(); });

it("F116-003 separa flujos, destinos y referencias sin conservar datos en claro", async () => {
  const ambito = "lote:cxc:org1:user1:destino";
  const clave = await claveMarcadorIntento(ambito, contenido);
  expect(clave).toMatch(/^lc:intento:v1:[a-f0-9]{64}$/);
  const repetido = { cuenta: "B-01", referencia: "Pago-Test-0932", monto: 105 };
  expect(await claveMarcadorIntento(ambito, repetido)).toBe(clave);
  expect(await claveMarcadorIntento(ambito.replace("cxc", "cxp"), contenido)).not.toBe(clave);
  expect(await claveMarcadorIntento(ambito + "2", contenido)).not.toBe(clave);
  expect(await claveMarcadorIntento(ambito, { ...contenido, referencia: "Pago-Test-0933" })).not.toBe(clave);
  const id = crypto.randomUUID();
  guardarMarcadorIntento(clave, id);
  clearSessionBrowserState();
  expect(localStorage.length).toBe(1);
  expect(localStorage.getItem(clave)).toBe(id);
});

it("F116-003 conserva la llave de otro envío e impide sustituir un marcador ilegible", async () => {
  const clave = await claveMarcadorIntento("programado:org:usuario:factura", contenido);
  const uno = crypto.randomUUID(), otro = crypto.randomUUID();
  guardarMarcadorIntento(clave, uno);
  guardarMarcadorIntento(clave, uno);
  expect(() => guardarMarcadorIntento(clave, otro)).toThrow(/historial/);
  borrarMarcadorIntento(clave, otro);
  expect(leerMarcadorIntento(clave)).toBe(uno);
  borrarMarcadorIntento(clave, uno);
  expect(leerMarcadorIntento(clave)).toBeNull();
  localStorage.setItem(clave, "ilegible");
  expect(() => guardarMarcadorIntento(clave, otro)).toThrow(/historial/);
  expect(localStorage.getItem(clave)).toBe("ilegible");
});
