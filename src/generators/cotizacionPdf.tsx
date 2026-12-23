import type { CotizacionRow } from "@/features/cotizacion/types";
import { prepararDocumentoCotizacion } from "@/features/cotizacion/application/prepararDocumentoCotizacion";
import { TASA_IVA } from "@/lib/financial/financialUtils";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { descargarPdf } from "@/pdf/render/descargarPdf";
import type { IdiomaCotizacionPdf } from "@/pdf/documents/cotizacionIdioma";

export async function generarPdfCotizacion(cotizacion: CotizacionRow, tasaIva = TASA_IVA, idioma: IdiomaCotizacionPdf = "es") {
  const scope = captureAuthOperationScope();
  const [{ props, nombre }, { CotizacionDocument }] = await Promise.all([
    prepararDocumentoCotizacion(cotizacion, tasaIva),
    import("@/pdf/documents/CotizacionDocument"),
  ]);
  scope.assertCurrent();
  await descargarPdf(<CotizacionDocument {...props} idioma={idioma} />, `${nombre}-${idioma}`);
}
