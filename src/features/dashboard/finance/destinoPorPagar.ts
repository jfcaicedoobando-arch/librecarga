/**
 * Destino de la tarjeta "Por pagar" del dashboard financiero (`/inicio`).
 *
 * La bandeja `/compras/por-pagar` corresponde a administración, contador,
 * tesorero y gerente_visor (`COMPRAS_POR_PAGAR_ROLES`). Para roles sin acceso
 * a esa bandeja (ej. `gerente_operaciones`, `auxiliar_contable`), la tarjeta
 * enlaza al listado de facturas de proveedor (`/compras/facturas`,
 * `FINANCE_READ_ROLES`), o al hub de Compras si tampoco lo tienen.
 */
import { ROUTES } from "@/constants/routes";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import type { AppRole } from "@/types/appRole";

export function resolveDestinoPorPagar(role: AppRole | null | undefined): string | undefined {
  const candidatas = [ROUTES.COMPRAS_POR_PAGAR, ROUTES.COMPRAS_FACTURAS, ROUTES.COMPRAS];
  return candidatas.find((ruta) => hasRouteAccess(role, ruta));
}
