import { obtenerTextoEstadoPdf } from "./textoEstadoPdf";

self.onmessage = async ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage(await obtenerTextoEstadoPdf(data));
  } catch {
    self.postMessage(null);
  }
};