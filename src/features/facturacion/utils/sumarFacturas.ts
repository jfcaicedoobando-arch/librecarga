/**
 * Fachada delgada: la implementación canónica vive en `@/lib/domain/sumarFacturas`
 * (compartida con `embarques`). Se conserva para consumidores y pruebas de
 * Facturación sin duplicar lógica.
 */
export {
  sumarFacturasPorMoneda,
  type FacturaSumable,
  type ResumenFacturasPorMoneda,
  type SumarOpts,
} from "@/lib/domain/sumarFacturas";
