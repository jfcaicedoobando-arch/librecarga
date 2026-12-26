/**
 * Encabezado de la página de factura de proveedor: folio interno, proveedor,
 * expediente enlazado, stepper de ciclo de vida y acciones contextuales.
 */
import { type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { ReceiptText } from "lucide-react";
import { DetailHeader } from "@/components/shared/DetailHeader";
import { useVolver } from "@/hooks/shared/useVolver";
import { DocumentoStatusStepper } from "@/components/shared/documento/DocumentoStatusStepper";
import { resumenFacturaRecibida } from "@/lib/domain/documentoEstados";
import { EstadoFacturaCxPCell } from "@/features/cxp/components/EstadoFacturaCxPCell";
import { formatDate } from "@/lib/formatters";
import type { FacturaCxP } from "@/features/cxp/services";

interface Props {
  factura: FacturaCxP;
  actions?: ReactNode;
}

export function FacturaProveedorHeader({ factura: f, actions }: Props) {
  const { state } = useLocation();
  const origen = (state as { from?: unknown } | null)?.from;
  const desdeTesoreria = typeof origen === "string"
    && origen.split("?")[0] === "/tesoreria/pagos-programados";
  const volver = useVolver(desdeTesoreria ? origen : "/compras/facturas");
  const resumen = resumenFacturaRecibida({
    estado: f.estado,
    estadoAprobacion: f.estado_aprobacion,
    estatus: f.estatus,
    diasVencido: f.dias_vencido,
  });

  return (
    <DetailHeader
      backTo={volver}
      backLabel={desdeTesoreria ? "Volver a Pagos programados" : "Volver a Facturas de proveedor"}
      icon={<ReceiptText className="h-6 w-6 shrink-0 text-accent" />}
      title={<span className="font-mono tabular-nums">{f.folio_interno}</span>}
      badge={<EstadoFacturaCxPCell factura={f} variant="detalle" />}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2">
          <span>{f.proveedor_nombre}</span>
          <span aria-hidden>•</span>
          <span>
            Folio prov.: <span className="font-mono">{f.folio_proveedor}</span>
          </span>
          {f.fecha_emision && (
            <>
              <span aria-hidden>•</span>
              <span>Expedida {formatDate(f.fecha_emision)}</span>
            </>
          )}
          {f.embarque_id && f.embarque_expediente && (
            <>
              <span aria-hidden>•</span>
              <span>
                Exp.:{" "}
                <Link
                  to={`/embarques/${f.embarque_id}`}
                  className="font-mono text-accent hover:underline"
                >
                  {f.embarque_expediente}
                </Link>
              </span>
            </>
          )}
        </span>
      }
      meta={<DocumentoStatusStepper resumen={resumen} className="flex-wrap [&_ol]:flex-wrap" />}
      trailing={actions ? <div className="w-full lg:w-auto">{actions}</div> : undefined}

    />
  );
}
