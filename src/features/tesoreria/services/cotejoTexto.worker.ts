import { obtenerTextoEstadoPdf } from "../../../../supabase/functions/parse-bank-statement/textoEstadoPdf.ts";
import type { EvidenciaTextoPdf } from "../../../../supabase/functions/parse-bank-statement/cotejoTextoPdf.ts";

export type RespuestaCotejoPdf = { tipo: "cotejo-pdf"; evidencia: EvidenciaTextoPdf | null };

self.onmessage = async ({ data }: MessageEvent<unknown>) => {
  if (!(data instanceof ArrayBuffer)) return;
  let evidencia: RespuestaCotejoPdf["evidencia"] = null;
  try {
    evidencia = await obtenerTextoEstadoPdf(data);
  } catch {
    // Los PDF dañados requieren cotejo manual.
  }
  self.postMessage({ tipo: "cotejo-pdf", evidencia } satisfies RespuestaCotejoPdf);
};
