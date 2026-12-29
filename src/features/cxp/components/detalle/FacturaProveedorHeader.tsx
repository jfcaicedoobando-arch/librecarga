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
import { liquidadaPorAjuste, type AplicacionesFactura } from "../../domain/ajusteFactura";

interface Props {
  factura: FacturaCxP;
  pagos?: AplicacionesFactura;
  actions?: ReactNode;
}

export function FacturaProveedorHeader({ factura: f, actions, pagos }: Props) {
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
      title={<span className="font-mono tabular-nums tracking-normal">{f.folio_interno}</span>}
      badge={f.estado === "Pagada" ? undefined : <EstadoFacturaCxPCell factura={f} variant="detalle" />}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2">
          <span>{f.proveedor_nombre}</span>
          <span aria-hidden>•</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Folio prov. <span className="font-mono">{f.folio_proveedor}</span>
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
      meta={liquidadaPorAjuste(f, pagos)
        ? <p className="text-body-sm"><strong>Liquidada por ajuste histórico</strong> · Sin salida bancaria</p>
        : <DocumentoStatusStepper resumen={resumen} multilinea />}
      trailing={actions}

    />
  );
}
