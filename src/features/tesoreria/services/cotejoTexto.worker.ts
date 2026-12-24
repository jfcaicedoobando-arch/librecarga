import { obtenerTextoEstadoPdf } from "../../../../supabase/functions/parse-bank-statement/textoEstadoPdf.ts";

self.onmessage = async ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage(await obtenerTextoEstadoPdf(data));
  } catch {
    self.postMessage(null);
  }
};