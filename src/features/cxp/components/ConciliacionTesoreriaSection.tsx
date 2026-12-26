/**
 * Conciliación automática de tesorería en el detalle de la factura de proveedor
 * (v13.396.0). Recalcula el saldo pendiente del proveedor y el estatus de la
 * factura a partir de los pagos y movimientos bancarios registrados.
 */
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDateTimeShort } from "@/lib/formatters";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { CONCILIAR_TESORERIA, hasRole } from "@/lib/access/permissionMatrix";
import type { AppRole } from "@/types/appRole";

import { useConciliacionAutomaticaFactura } from "@/features/cxp/hooks/useConciliarTesoreria";
import { resumenConciliacion } from "@/features/cxp/services/conciliacionResumen";
import { ConciliacionIncidencias } from "./ConciliacionTesoreriaSection.incidencias";

interface Props {
  facturaId: string;
  monedaFactura: string;
}

export function ConciliacionTesoreriaSection({ facturaId, monedaFactura }: Props) {
  const { role } = usePermissions();
  const puedeConciliar = hasRole(CONCILIAR_TESORERIA, role as AppRole | null);
  const conciliar = useConciliacionAutomaticaFactura(facturaId, puedeConciliar);
  const reporte = conciliar.data ?? null;
  const resumen = resumenConciliacion(reporte);
  const factura = reporte?.facturas.find((f) => f.facturaId === facturaId) ?? null;

  if (!puedeConciliar) {
    return (
      <section className="space-y-3">
        <SectionHeading
          as="h3"
          variant="subsection"
          description="Solicita a Contabilidad o Administración que revise el saldo y el estatus de esta factura."
        >
          Comprobación de pagos y saldo
        </SectionHeading>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <SectionHeading
        as="h3"
        variant="subsection"
        className="flex-wrap"
        description="Recalcula el saldo y el estatus de la factura con sus pagos y apuntes registrados. Para comprobar el cargo del PDF, consulta el vínculo bancario."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => conciliar.mutate({ facturaId })}
            disabled={conciliar.isPending}
          >
            <RefreshCw className={conciliar.isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {conciliar.isPending ? "Comprobando…" : "Revisar pagos y saldo"}
          </Button>
        }
      >
        Comprobación de pagos y saldo
      </SectionHeading>


      <div className="rounded-md border divide-y">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5">
          {resumen.cuadrado ? (
            <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden />
          ) : (
            <AlertTriangle className="h-4 w-4 text-warning shrink-0" aria-hidden />
          )}
          <span className="text-body">{resumen.mensaje}</span>
          {reporte?.conciliadoAt && (
            <span className="ml-auto text-body-sm text-muted-foreground">
              {formatDateTimeShort(reporte.conciliadoAt)}
            </span>
          )}
        </div>

        {factura && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2.5 text-body">
            <span className="text-muted-foreground text-body-sm">Esta factura</span>
            <span className="tabular-nums">
              Pagado {formatCurrency(factura.pagado, factura.moneda)}
            </span>
            <span className="tabular-nums font-medium">
              Saldo {formatCurrency(factura.saldo, factura.moneda)}
            </span>
            <Badge variant="outline">{factura.estado}</Badge>
            <span className="text-body-sm text-muted-foreground">
              {factura.pagos} {factura.pagos === 1 ? "pago" : "pagos"} · {factura.movimientos} {factura.movimientos === 1 ? "movimiento" : "movimientos"}
            </span>
          </div>
        )}

        {resumen.saldoPorMoneda.length > 0 && (
          <details className="px-3 py-2.5 text-body-sm">
            <summary className="cursor-pointer font-medium">Consultar saldo global del proveedor</summary>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body">
            <span className="text-muted-foreground text-body-sm">Saldo pendiente del proveedor
              <span className="block text-label">Facturas aprobadas de esta organización · todos los meses · por moneda</span>
            </span>
            {resumen.saldoPorMoneda.map((s) => (
              <span key={s.moneda} className="tabular-nums">
                {formatCurrency(s.saldo, s.moneda)}
                <span className="ml-1 text-body-sm text-muted-foreground">
                  ({s.facturasAbiertas} abierta{s.facturasAbiertas === 1 ? "" : "s"})
                </span>
              </span>
            ))}
            </div>
          </details>
        )}
      </div>

      <ConciliacionIncidencias
        incidencias={reporte?.incidencias ?? []}
        monedaFactura={monedaFactura}
      />
    </section>
  );
}
