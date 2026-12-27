import { getDocument } from "unpdf/pdfjs";

// El lector se carga al abrir un REP. Los bytes se procesan sin recursos externos.
export function cargarDocumento(data: ArrayBuffer) {
  return getDocument({ data: new Uint8Array(data), useWorkerFetch: false, useWasm: false });
}
