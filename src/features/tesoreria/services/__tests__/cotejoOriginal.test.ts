// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cotejarOriginal } from "../cotejoOriginal";
import { descargarOriginalPdf } from "../estadoPdf";
import { evidenciaTextoPdf } from "../../../../../supabase/functions/parse-bank-statement/cotejoTextoPdf.ts";

const permisos = vi.hoisted(() => ({ isCurrent: vi.fn() }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => permisos }));
vi.mock("../estadoPdf", () => ({ descargarOriginalPdf: vi.fn() }));
const bytes = "solo prueba";
const huella = "sha256:" + createHash("sha256").update(bytes).digest("hex");
const detener = vi.fn();
const inicio = vi.fn();

class Analizador {
  onmessage: ((ev: { data: unknown }) => void) | undefined;
  terminate = detener;
  postMessage = inicio;
}
beforeEach(() => {
  vi.resetAllMocks();
  permisos.isCurrent.mockReturnValue(true);
  vi.stubGlobal("Worker", Analizador);
  vi.mocked(descargarOriginalPdf).mockResolvedValue(new Blob([bytes]));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("la huella incorrecta y la descarga denegada bloquean la revisión antes de iniciar el análisis", async () => {
  const { signal } = new AbortController();
  await expect(cotejarOriginal("cuenta", "id", "sha256:" + "0".repeat(64), signal)).resolves.toBe("no-verificado");
  vi.mocked(descargarOriginalPdf).mockRejectedValueOnce(new Error("privado"));
  await expect(cotejarOriginal("cuenta", "id", huella, signal)).resolves.toBe("no-verificado");
  expect(inicio).not.toHaveBeenCalled();
});

it("solo transfiere el PDF verificado y descarta el análisis si la sesión cambió", async () => {
  inicio.mockImplementation(function(this: Analizador, transferencia, lista) {
    expect(lista).toEqual([transferencia]);
    permisos.isCurrent.mockReturnValue(false);
    this.onmessage?.({ data: { tipo: "cotejo-pdf", evidencia: evidenciaTextoPdf([["BBVA"]]) } });
  });
  await expect(cotejarOriginal("cuenta", "id", huella, new AbortController().signal)).resolves.toBe("no-verificado");
  expect(detener).toHaveBeenCalledOnce();
});

it("ignora el aviso de PDF.js y espera el resultado del cotejo", async () => {
  const evidencia = evidenciaTextoPdf([["BBVA"]]);
  inicio.mockImplementation(function(this: Analizador) {
    this.onmessage?.({ data: { sourceName: "worker", targetName: "main", action: "ready" } });
    expect(detener).not.toHaveBeenCalled();
    this.onmessage?.({ data: { tipo: "cotejo-pdf", evidencia } });
  });
  await expect(cotejarOriginal("cuenta", "id", huella, new AbortController().signal)).resolves.toEqual(evidencia);
  expect(detener).toHaveBeenCalledOnce();
});

it("interrumpe y descarta el trabajo si el operador cierra el editor", async () => {
  const control = new AbortController();
  inicio.mockImplementation(() => control.abort());
  await expect(cotejarOriginal("cuenta", "id", huella, control.signal)).resolves.toBe("no-verificado");
  expect(detener).toHaveBeenCalledOnce();
});

it("finaliza el worker que supera el límite sin afirmar coincidencias", async () => {
  vi.useFakeTimers();
  let inicioTrabajo: () => void = () => {};
  const iniciado = new Promise<void>((resolver) => { inicioTrabajo = resolver; });
  inicio.mockImplementation(() => inicioTrabajo());
  const trabajo = cotejarOriginal("cuenta", "id", huella, new AbortController().signal);
  await iniciado;
  await vi.advanceTimersByTimeAsync(12000);
  await expect(trabajo).resolves.toBe("no-comparable");
  expect(detener).toHaveBeenCalledOnce();
});
