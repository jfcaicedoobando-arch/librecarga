/**
 * Adaptador thin para descargar la carta encomienda en PDF.
 * El documento se carga dinámicamente para no arrastrar @react-pdf al bundle inicial.
 */
import type { CartaEncomiendaProps } from "@/pdf/documents/CartaEncomiendaDocument";
import { descargarPdf } from "@/pdf/render/descargarPdf";
import { nombreArchivoCarta } from "@/features/embarques/domain/cartaEncomienda";

export async function generarCartaEncomiendaPdf(props: CartaEncomiendaProps): Promise<void> {
  const { CartaEncomiendaDocument } = await import("@/pdf/documents/CartaEncomiendaDocument");
  await descargarPdf(
    <CartaEncomiendaDocument {...props} />,
    nombreArchivoCarta(props.naviera, props.variables.blMaster),
  );
}
