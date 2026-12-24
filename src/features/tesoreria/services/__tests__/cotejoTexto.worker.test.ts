// @vitest-environment node
import { PDFDocument } from "pdf-lib";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("el worker entrega el cotejo del PDF y devuelve sólo null al recibir un archivo dañado", async () => {
  const postMessage = vi.fn();
  const canal: { postMessage: typeof postMessage; onmessage?: (event: MessageEvent<ArrayBuffer>) => Promise<void> } = {
    postMessage,
  };
  vi.stubGlobal("self", canal);
  await import("../cotejoTexto.worker");
  const enviar = canal.onmessage;
  if (!enviar) throw new Error("El worker no instaló su lector");
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("2026-10-01 A1234 Cargo 12.40 Cuota");
  const data = Uint8Array.from(await pdf.save()).buffer;
  await enviar(new MessageEvent("message", { data }));
  expect(postMessage).toHaveBeenCalledTimes(1);
  expect(postMessage.mock.calls[0][0]).toMatchObject({
    paginas: 1, sinTexto: [],
    movimientos: [{ pagina: 1, fecha: "2026-10-01", referencia: "A1234", centavos: -1240 }],
  });
  await enviar(new MessageEvent("message", { data: new ArrayBuffer(0) }));
  expect(postMessage).toHaveBeenCalledTimes(2);
  expect(postMessage).toHaveBeenLastCalledWith(null);
});
