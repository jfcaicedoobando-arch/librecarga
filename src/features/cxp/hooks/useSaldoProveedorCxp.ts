/**
 * Saldo abierto agregado de un proveedor en una moneda dada (v13.393.0).
 * Alimenta la vista previa del impacto del pago en el saldo del proveedor.
 */
import { facturaProveedorConSaldo } from "@/features/cxp/services/estadoFacturaProveedor";
import { useQuery } from "@tanstack/react-query";
import { fetchFacturasCxP } from "@/features/cxp/services";
import { cxp as cxpKeys } from "@/features/cxp/queryKeys";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";

export interface SaldoAbiertoProveedor {
  saldoTotal: number;
  facturasAbiertas: number;
  facturaActualEnAbiertas: boolean;
}

const ESTATUS_ABIERTOS = new Set(["Vigente", "Parcial", "Por vencer", "Vencida"]);

export function useSaldoProveedorCxp(
  proveedorId: string | null,
  moneda: string | null,
  enabled = true,
  facturaId: string | null = null,
) {
  const { organizationId, orgListo } = useOrgFilter();
  return useQuery({
    queryKey: cxpKeys.facturasAbiertasProveedor(
      proveedorId ? `${proveedorId}:${moneda ?? "todas"}:${organizationId ?? "sin-org"}` : null,
    ),
    queryFn: () => fetchFacturasCxP({ proveedor_id: proveedorId ?? undefined }),
    enabled: enabled && orgListo && Boolean(proveedorId),
    staleTime: 15_000,
    select: (rows): SaldoAbiertoProveedor => {
      const abiertas = rows.filter(
        (f) =>
          ESTATUS_ABIERTOS.has(f.estatus) &&
          facturaProveedorConSaldo(f) &&
          (!moneda || f.moneda === moneda),
      );
      return {
        saldoTotal: abiertas.reduce((acc, f) => acc + f.saldo, 0),
        facturasAbiertas: abiertas.length,
        facturaActualEnAbiertas: facturaId ? abiertas.some((f) => f.id === facturaId) : true,
      };
    },
  });
}
