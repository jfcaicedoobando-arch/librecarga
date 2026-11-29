/**
 * KPIs del libro maestro de pagos: cobrado, pagado, neto y número de pagos.
 * Todos los importes se muestran en MXN al tipo de cambio de cada pago.
 * v13.5xx: migrado a `KpiCard` — plano por defecto, color sólo en alarma (neto negativo).
 */
import { KpiCard } from "@/components/shared/KpiCard";
import { formatCurrency } from "@/lib/formatters";
import type { TotalesLibroPagos } from "@/features/tesoreria/domain/libroPagos";

interface Props {
  totales: TotalesLibroPagos;
  isLoading: boolean;
  isError: boolean;
}

export function LibroPagosKpis({ totales, isLoading, isError }: Props) {
  const importe = (valor: number) => isError ? "N/D" : formatCurrency(valor, "MXN");
  const netoNegativo = !isError && totales.netoMxn < 0;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard label="Cobrado a clientes" value={importe(totales.cobradoMxn)} loading={isLoading} />
        <KpiCard label="Pagado a proveedores" value={importe(totales.pagadoMxn)} loading={isLoading} />
        <KpiCard
          label="Neto del periodo"
          value={importe(totales.netoMxn)}
          variant={netoNegativo ? "destructive" : "default"}
          loading={isLoading}
        />
        <KpiCard label="Pagos registrados" value={isError ? "N/D" : String(totales.conteo)} loading={isLoading} />
      </div>
      {isError ? (
        <p className="text-body-sm text-muted-foreground">No se pudieron cargar los totales del período.</p>
      ) : (
        <p className="text-body-sm text-muted-foreground">
          Devoluciones de anticipos: <span className="tabular-nums font-medium">{formatCurrency(totales.devueltoMxn, "MXN")}</span>, incluidas en el neto.
          Los equivalentes en pesos usan el tipo de cambio guardado; las devoluciones usan el TC del anticipo original.
          Los cobros con complemento de pago cancelado se conservan como histórico, pero no suman en
          estos totales.
          {/* MNY-P2.3: los pagos sin T/C registrado no se valúan con una tasa inventada. */}
          {totales.sinTcCount > 0
            ? ` ${totales.sinTcCount} pago(s) en moneda extranjera no tienen tipo de cambio registrado y quedan fuera de los totales en pesos.`
            : ""}
        </p>
      )}
    </div>
  );
}
