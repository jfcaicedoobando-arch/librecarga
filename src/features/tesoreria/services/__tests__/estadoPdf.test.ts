// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";
import { lecturaVacia } from "../../domain/estadoPdf";
import {
  descargarOriginalPdf, guardarLecturaPdf, guardarOriginalPdf, listarEstadosPdf, reenviarEstadoPdf,
} from "../estadoPdf";

const { invoke, rpc } = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn() }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc, functions: { invoke } }) }));
const id = "aaaafaaa-0000-4000-8000-000000000001";
const estado = {
  id, from: "2026-10-01", to: "2026-10-31", currency: "USD", status: "received",
  support: "sha256:" + "1".repeat(64), version: 1, deliveredVersion: 0, lectura: null,
};
const file = new File(["%PDF-1.7\ncontenido\n%%EOF"], "prueba.pdf", { type: "application/pdf" });
afterEach(() => { vi.resetAllMocks(); vi.useRealTimers(); });

it("conserva el archivo y permite reintentar la entrega sin volver a transmitir el PDF desde el navegador", async () => {
  rpc.mockResolvedValue({ data: estado });
  const checked = { data: { ready: true, documentOnly: true, cuenta: "cuenta", desde: estado.from, hasta: estado.to } };
  invoke.mockResolvedValueOnce(checked).mockResolvedValueOnce({ error: { message: "contenido privado" } });
  const send = () => guardarOriginalPdf("cuenta", file, estado.from, estado.to);
  expect(await send()).toEqual(estado);
  expect(rpc).toHaveBeenCalledWith("banco_estado_pdf", {
    p_cuenta: "cuenta", p_accion: "recibir", p_datos: {
      desde: estado.from, hasta: estado.to, base64: btoa("%PDF-1.7\ncontenido\n%%EOF"),
    },
  });
  expect(invoke).toHaveBeenCalledWith("librepaq-sync", { body: { action: "statement", cuenta: "cuenta", id } });
  invoke.mockResolvedValueOnce({ data: { ...estado, deliveredVersion: 1 } });
  expect((await reenviarEstadoPdf("cuenta", id)).deliveredVersion).toBe(1);
  expect(rpc).toHaveBeenCalledTimes(1);
  rpc.mockResolvedValueOnce({ data: { ...estado, deliveredVersion: 1 } });
  invoke.mockResolvedValueOnce(checked);
  expect((await send()).deliveredVersion).toBe(1);
  expect(invoke).toHaveBeenCalledTimes(4);
});

it.each([
  { data: { ready: false, code: "account" } }, { data: { code: "overlap" } }, { error: {} },
  { data: { ready: false, code: "locked" } },
  { data: { ready: true, documentOnly: true, cuenta: "otra", desde: estado.from, hasta: estado.to } },
  { data: { ready: true, documentOnly: true, cuenta: "cuenta", desde: estado.to, hasta: estado.to } },
  { data: { ready: true, documentOnly: true, cuenta: "cuenta", desde: estado.from, hasta: estado.from } },
  { data: { ready: true, documentOnly: false, cuenta: "cuenta", desde: estado.from, hasta: estado.to } },
  { data: { ready: true, cuenta: "cuenta", desde: estado.from, hasta: estado.to } },
])("antes de guardar exige un destino verificado sin enviar el PDF al comprobar", async (answer) => {
  invoke.mockResolvedValueOnce(answer);
  await expect(guardarOriginalPdf("cuenta", file, estado.from, estado.to)).rejects.toThrow("PDF sin guardar");
  expect(invoke).toHaveBeenCalledWith("librepaq-sync", {
    body: { action: "statement-check", cuenta: "cuenta", desde: estado.from, hasta: estado.to },
  });
  expect(rpc).not.toHaveBeenCalled();
});

it("distingue catálogo y versión de LibrePaq sin pedir una equivalencia ni compartir bytes", async () => {
  const guardar = () => guardarOriginalPdf("cuenta", file, estado.from, estado.to);
  invoke.mockResolvedValueOnce({ data: { ready: false, code: "account" } })
    .mockResolvedValueOnce({ data: { ready: false, code: "upgrade" } });
  await expect(guardar()).rejects.toThrow(/banco, la terminación y la moneda en el catálogo/);
  await expect(guardar()).rejects.toThrow(/actualizar LibrePaq/);
  expect(rpc).not.toHaveBeenCalled();
});

it("no sustituye un original guardado por el acuse de otro documento ni acepta versiones imposibles", async () => {
  const checked = { data: { ready: true, documentOnly: true, cuenta: "cuenta", desde: estado.from, hasta: estado.to } };
  rpc.mockResolvedValue({ data: estado });
  invoke.mockResolvedValueOnce(checked)
    .mockResolvedValueOnce({ data: { ...estado, deliveredVersion: 1, support: "sha256:" + "2".repeat(64) } })
    .mockResolvedValueOnce({ data: { ...estado, deliveredVersion: 1, id: crypto.randomUUID() } })
    .mockResolvedValueOnce({ data: { ...estado, deliveredVersion: 2 } });
  expect(await guardarOriginalPdf("cuenta", file, estado.from, estado.to)).toEqual(estado);
  await expect(reenviarEstadoPdf("cuenta", id)).rejects.toThrow(/otro PDF/);
  await expect(reenviarEstadoPdf("cuenta", id)).rejects.toThrow();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("deja que avance la lectura si el envío tarda y mantiene la versión esperada", async () => {
  vi.useFakeTimers();
  const lectura = lecturaVacia();
  rpc.mockResolvedValue({ data: { ...estado, version: 2, status: "review", lectura } });
  invoke.mockReturnValue(new Promise(() => {}));
  const result = guardarLecturaPdf("cuenta", id, 1, lectura, "ia");
  await vi.advanceTimersByTimeAsync(2000);
  expect(await result).toMatchObject({ version: 2, deliveredVersion: 0 });
  expect(rpc).toHaveBeenCalledWith("banco_estado_pdf", {
    p_cuenta: "cuenta", p_accion: "lectura", p_datos: { id, version: 1, lectura, origen: "ia" },
  });
});

it("consulta por periodo y recupera el PDF privado", async () => {
  rpc.mockResolvedValueOnce({ data: [estado] }).mockResolvedValueOnce({ data: { base64: btoa("%PDF-") } });
  expect(await listarEstadosPdf("cuenta", estado.from, estado.to)).toEqual([estado]);
  const doc = await descargarOriginalPdf("cuenta", id);
  expect([doc.type, doc.size]).toEqual(["application/pdf", 5]);
  expect(rpc).toHaveBeenLastCalledWith("banco_estado_pdf", {
    p_cuenta: "cuenta", p_accion: "descargar", p_datos: { id },
  });
});

it("rechaza otros formatos y oculta mensajes internos de guardado y reenvío", async () => {
  await expect(guardarOriginalPdf("cuenta", new File(["pdf"], "archivo.doc"), estado.from, estado.to))
    .rejects.toThrow(/PDF/);
  rpc.mockResolvedValueOnce({ error: { message: "LC_PDF_VERSION" } }).mockResolvedValueOnce({ error: { message: "secreto" } });
  await expect(guardarLecturaPdf("cuenta", id, 1, lecturaVacia(), "manual")).rejects.toThrow(/versión más reciente/);
  await expect(descargarOriginalPdf("cuenta", id)).rejects.toThrow(/No se pudo recuperar/);
  invoke.mockResolvedValue({ error: {} });
  await expect(reenviarEstadoPdf("cuenta", id)).rejects.toThrow(/Entrega pendiente/);
});

it("no envía con otra sesión un archivo local pendiente o una lectura recién guardada", async () => {
  const original = guardarOriginalPdf("cuenta", file, estado.from, estado.to);
  revokeAuthOperations();
  await expect(original).rejects.toThrow(/cambió el usuario/);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: estado });
  const lectura = guardarLecturaPdf("cuenta", id, 1, lecturaVacia(), "manual");
  revokeAuthOperations();
  await expect(lectura).rejects.toThrow(/cambió el usuario/);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(invoke).not.toHaveBeenCalled();
});
