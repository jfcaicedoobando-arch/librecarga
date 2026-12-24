// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { LecturaPdf } from "../../domain/estadoPdf";
import { guardarLecturaPdf, revisarEnServidor, type EstadoPdf } from "../estadoPdf";

const { rpc, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc, functions: { invoke } }) }));
const id = crypto.randomUUID();
const actual: EstadoPdf = {
  id, support: "sha256:" + "7".repeat(64), version: 2, deliveredVersion: 2, currency: "USD",
  from: "2026-11-01", to: "2026-11-30", status: "review", lectura: null,
};
const lectura: LecturaPdf = {
  bank: "BBVA", accountLast4: "1234", currency: actual.currency, from: actual.from, to: actual.to,
  pages: 1, readPages: [1], opening: 100, closing: 100, credits: 0, debits: 0,
  creditCount: 0, debitCount: 0, lines: [], status: "verified",
};
const cotejo = {
  estado: id, anterior: actual.version, soporte: actual.support, firma: "1".repeat(64),
  lectura: "2".repeat(64), inicial: "3".repeat(64), cambio: true, resultado: "correccion",
  modeloReportado: true, texto: null,
};
afterEach(() => vi.resetAllMocks());

it("sólo verifica la versión cotejada con la confirmación humana y su motivo", async () => {
  await expect(guardarLecturaPdf("cta", id, 2, lectura, "manual")).rejects.toThrow(/cotejo cambió/);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: cotejo });
  const revision = await revisarEnServidor("cta", actual, lectura);
  expect(rpc).toHaveBeenCalledWith("banco_estado_pdf", {
    p_cuenta: "cta", p_accion: "cotejar", p_datos: { id, version: 2, lectura },
  });
  const decision = { firma: revision.firma, confirmo: true, acepto: true, motivo: "Validé el saldo final en la página 1" } as const;
  const respuesta = { ...actual, status: "verified", version: 3, deliveredVersion: 3, lectura };
  rpc.mockResolvedValueOnce({ data: respuesta });
  const guardado = await guardarLecturaPdf("cta", id, 2, lectura, { origen: "manual", decision });
  expect(guardado).toEqual(respuesta);
  expect(rpc).toHaveBeenLastCalledWith("banco_estado_pdf", {
    p_cuenta: "cta", p_accion: "lectura", p_datos: { id, version: 2, lectura, origen: "manual", decision },
  });
  expect(invoke).not.toHaveBeenCalled();
});

it.each([{ estado: crypto.randomUUID() }, { anterior: 1 }, { soporte: "sha256:" + "9".repeat(64) }])(
  "rechaza cotejos ajenos a la versión y al documento, sin retransmitir", async distinto => {
    rpc.mockResolvedValueOnce({ data: { ...cotejo, ...distinto } });
    await expect(revisarEnServidor("cta", actual, lectura)).rejects.toThrow(/confirma la versión actual/);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
  },
);

it.each([
  ["LC_PDF_COTEJO", /versión actual/],
  ["LC_PDF_ORIGINAL", /verificar el PDF original/],
  ["LC_PDF_FUENTE", /reintenta la lectura/],
  ["LC_PDF_EXCEPCION", /8 a 300 caracteres/],
])("traduce el rechazo del servidor %s antes de confirmar", async (message, esperado) => {
  rpc.mockResolvedValueOnce({ error: { message } });
  await expect(revisarEnServidor("cta", actual, lectura)).rejects.toThrow(esperado);
  expect(invoke).not.toHaveBeenCalled();
});
