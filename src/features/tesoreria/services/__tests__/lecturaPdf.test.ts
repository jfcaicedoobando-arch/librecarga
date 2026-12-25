import { expect, it, vi } from "vitest";
import { lecturaVacia } from "../../domain/estadoPdf";
import { leerEstadoPdf } from "../lecturaPdf";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ functions: { invoke } }) }));
const cuenta = { id: "cuenta", organization_id: "org", banco: "BBVA", numero_cuenta: "5555", moneda: "USD" };
it("pide leer el original sin pasar archivos ni información bancaria por segunda vez", async () => {
  invoke.mockResolvedValueOnce({ data: { lectura: lecturaVacia() } });
  await expect(leerEstadoPdf(cuenta, "archivo")).resolves.toEqual({ ...lecturaVacia(), modelReport: "model_unreported" });
  expect(invoke).toHaveBeenCalledWith("parse-bank-statement", {
    headers: { "x-organization-id": "org" }, body: { cuenta: "cuenta", id: "archivo" },
  });
});

it.each([[402, "crédito"], [504, "tiempo"], [403, "permiso"], [422, "contraseña"], [429, "límite"], [500, "no terminó"]])(
  "traduce el fallo %i sin incluir la respuesta original", async (status, mensaje) => {
    invoke.mockResolvedValueOnce({ error: { context: { status }, message: "datos privados" } });
    await expect(leerEstadoPdf(cuenta, "a")).rejects.toThrow(String(mensaje));
  },
);

it.each(["model_reported", "model_unreported", "modelo privado"])(
  "identifica si llegó el reporte sin propagar nombres ni datos del proveedor %s", async (modelReport) => {
    invoke.mockResolvedValueOnce({ data: { lectura: { ...lecturaVacia(), modelReport: "model_reported" }, modelReport } });
    const res = await leerEstadoPdf(cuenta, "archivo");
    expect(res.modelReport).toBe(modelReport === "model_reported" ? "model_reported" : "model_unreported");
  },
);

it("rechaza una IA que intente comprobar o cambiar la condición de la lectura", async () => {
  invoke.mockResolvedValueOnce({ data: { lectura: { ...lecturaVacia(), status: "verified" } } });
  await expect(leerEstadoPdf(cuenta, "archivo")).rejects.toThrow(/incompleta/);
});
