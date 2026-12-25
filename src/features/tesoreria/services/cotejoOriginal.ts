import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import type { EvidenciaTextoPdf } from "../../../../supabase/functions/parse-bank-statement/cotejoTextoPdf.ts";
import type { RespuestaCotejoPdf } from "./cotejoTexto.worker";
import { descargarOriginalPdf } from "./estadoPdf";

export type TextoOriginal = EvidenciaTextoPdf | "no-comparable" | "no-verificado";

function leer(bytes: ArrayBuffer, signal: AbortSignal) {
  return new Promise<TextoOriginal>((resolve) => {
    const worker = new Worker(new URL("./cotejoTexto.worker.ts", import.meta.url), { type: "module" });
    function terminar(resultado: TextoOriginal) {
      clearTimeout(timer);
      signal.removeEventListener("abort", detener);
      worker.terminate();
      resolve(resultado);
    }
    const detener = () => terminar("no-comparable");
    const timer = setTimeout(detener, 12000);
    signal.addEventListener("abort", detener, { once: true });
    // PDF.js también publica mensajes internos desde el worker, como «ready».
    worker.onmessage = ({ data }: MessageEvent<RespuestaCotejoPdf | null>) => {
      if (data?.tipo === "cotejo-pdf") terminar(data.evidencia ?? "no-comparable");
    };
    worker.onmessageerror = detener;
    worker.onerror = (e) => { e.preventDefault(); detener(); };
    try { worker.postMessage(bytes, [bytes]); } catch { detener(); }
  });
}

export async function cotejarOriginal(cuenta: string, id: string, huella: string, signal: AbortSignal): Promise<TextoOriginal> {
  const scope = captureAuthDataScope();
  let bytes: ArrayBuffer;
  try {
    const pdf = await descargarOriginalPdf(cuenta, id);
    if (!scope.isCurrent() || signal.aborted || !pdf.size || pdf.size > 10 * 1024 * 1024) return "no-verificado";
    bytes = await pdf.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const real = "sha256:" + Array.from(hash, (v) => v.toString(16).padStart(2, "0")).join("");
    if (huella !== real || !scope.isCurrent() || signal.aborted) return "no-verificado";
  } catch {
    return "no-verificado";
  }
  try {
    const datos = await leer(bytes, signal);
    return scope.isCurrent() && !signal.aborted ? datos : "no-verificado";
  } catch {
    return "no-comparable";
  }
}
