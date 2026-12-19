import { expect, it, vi } from "vitest";

it("conserva fechas e importes textuales del CSV solo si se solicita", async () => {
  const postMessage = vi.fn();
  const worker = { onmessage: (_event: MessageEvent) => {}, postMessage };
  vi.stubGlobal("self", worker);
  try {
    await import("../readWorkbook.worker");
    const buffer = new TextEncoder().encode("fecha,importe\n03/04/2026,0012").buffer;
    worker.onmessage(new MessageEvent("message", { data: { buffer, conservarTexto: true } }));
    expect(postMessage).toHaveBeenCalledWith({ rows: [{ fecha: "03/04/2026", importe: "0012" }] });
    worker.onmessage(new MessageEvent("message", { data: { buffer } }));
    expect(postMessage).toHaveBeenLastCalledWith({ rows: [expect.objectContaining({ importe: 12 })] });
  } finally {
    vi.unstubAllGlobals();
  }
});
