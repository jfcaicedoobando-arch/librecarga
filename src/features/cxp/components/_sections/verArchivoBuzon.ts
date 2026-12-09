import { abrirFacturaEntrante } from "@/features/cxp/services/facturasEntrantes";
import { notifyError } from "@/lib/ui/appFeedback";

/** Abre el archivo del buzón notificando el error de forma uniforme. */
export async function verArchivoBuzon(path: string, nombre: string): Promise<void> {
  try {
    await abrirFacturaEntrante(path, nombre);
  } catch (error) {
    notifyError(undefined, {
      title: "No se pudo abrir el archivo del buzón",
      error,
      method: "ABRIR_FACTURA_ENTRANTE_CAPTURA",
    });
  }
}
