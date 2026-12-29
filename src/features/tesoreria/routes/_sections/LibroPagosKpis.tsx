/**
 * KPIs del libro maestro de pagos: cobrado, pagado, neto y número de pagos.
 * Todos los importes se muestran en MXN al tipo de cambio de cada pago.
 * v13.5xx: migrado a `KpiCard` — plano por defecto, color sólo en alarma (neto negativo).
 */
import { KpiCard } from "@/components/shared/KpiCard";
import { formatCurrency } from "@/lib/formatters";
import { resumenOrigen } from "../../services/libroPagosExport";
import type { TotalesLibroPagos, PagoLibro } from "@/features/tesoreria/domain/libroPagos";

interface Props {
  totales: TotalesLibroPagos;
  pagos?: PagoLibro[];
  isLoading: boolean;
  isError: boolean;
}

export function LibroPagosKpis({ totales, pagos, isLoading, isError }: Props) {
  const desglose = pagos && !isLoading && !isError ? resumenOrigen(pagos) : null;
  const importe = (valor: number) => isError ? "N/D" : formatCurrency(valor, "MXN");
  const netoNegativo = !isError && totales.netoMxn < 0;

  return (
    <div className="space-y-2">
      {desglose && <section className="lc-ledger space-y-1 border-b pb-3 text-body-sm tabular-nums wrap-anywhere" aria-label="Moneda de origen">
        <p className="font-medium">{desglose.conteo}</p>
        {desglose.totales.map(linea => <p key={linea}>{linea}</p>)}
      </section>}
      <p className="text-body-sm text-muted-foreground">Equivalentes en MXN</p>
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Cobrado a clientes" value={importe(totales.cobradoMxn)} loading={isLoading} />
        <KpiCard label="Pagado a proveedores" value={importe(totales.pagadoMxn)} loading={isLoading} />
        <KpiCard
          label="Neto del periodo"
          value={importe(totales.netoMxn)}
          variant={netoNegativo ? "destructive" : "default"}
          loading={isLoading}
        />
        <KpiCard label="Filas visibles" value={isError ? "N/D" : String(totales.conteo)} loading={isLoading} />
      </div>
      {isError ? (
        <p className="text-body-sm text-muted-foreground">No se pudieron cargar los totales del período.</p>
      ) : (
        <p className="text-body-sm text-muted-foreground tabular-nums">
          Devoluciones de anticipos: {formatCurrency(totales.devueltoMxn, "MXN")}, incluidas en el neto.
          Los equivalentes usan el tipo de cambio guardado. Las devoluciones usan el del anticipo original.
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
