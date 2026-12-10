import { PortalPageShell } from "@/features/portal/components/layout/PortalPageShell";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useParams, Link } from "react-router";
import { Button } from "@/components/ui/button";
import { DetailSkeleton } from "@/components/shared/skeletons";
import { DetailHeader } from "@/components/shared/DetailHeader";
import { FileText, FileCode2, Ship, AlertTriangle, Receipt } from "lucide-react";
import EmptyState from "@/components/empty/EmptyState";

import { estadoConSaldoPortal } from "@/features/portal/domain/portalFacturaSaldo";
import { usePortalFactura, usePortalResumenSaldoFactura } from "@/features/portal/hooks";
import { useRegisterBreadcrumbLabel } from "@/lib/contexts/BreadcrumbContext";
import { formatCurrency } from "@/lib/formatters";
import { ROUTES } from "@/constants/routes";
import { resolverEstadoFacturaCliente } from "@/lib/domain/estadosFactura";
import { useDescargarCfdi } from "@/features/facturacion/hooks/useDescargarCfdi";
import PortalFacturaResumenCard from "@/features/portal/components/factura/PortalFacturaResumenCard";
import PortalFacturaConceptosTable from "@/features/portal/components/factura/PortalFacturaConceptosTable";
import PortalFacturaPagosCard from "@/features/portal/components/factura/PortalFacturaPagosCard";

import { useDocumentTitle } from "@/hooks/shared";
import { useVolver } from "@/hooks/shared/useVolver";
import { ErrorState } from "@/components/shared/states/ErrorState";

function useEstadoVisible(factura: ReturnType<typeof usePortalFactura>["data"]) {
  // La tarjeta de movimientos comparte esta consulta mediante la misma clave de React Query.
  const resumen = usePortalResumenSaldoFactura(factura?.estado === "Pagada" ? factura.id : undefined);
  if (!factura) return null;
  const estado = estadoConSaldoPortal(factura.estado, resumen.isError ? null : resumen.data);
  return estado && resolverEstadoFacturaCliente(estado, factura.fecha_vencimiento);
}

export default function PortalFacturaDetalle() {
  const { id } = useParams<{ id: string }>();
  const volver = useVolver(ROUTES.PORTAL_FACTURAS);
  const { data: factura, isLoading, isError, refetch } = usePortalFactura(id);
  const estadoVisible = useEstadoVisible(factura);
  useRegisterBreadcrumbLabel(id, factura?.numero);
  useDocumentTitle(factura ? `Factura · ${factura.numero}` : "Factura");

  // v13.458.0 — Las facturas timbradas guardan URLs de FacturApi (no del
  // almacenamiento propio); se descargan por el proxy autenticado igual que
  // en la vista admin. Antes se intentaba firmar un objeto inexistente y
  // fallaba con "Object not found".
  const descargar = useDescargarCfdi(factura?.id);

  if (isLoading) {
    return <DetailSkeleton />;
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <ErrorState onRetry={() => void refetch()} />
      </div>
    );
  }

  if (!factura) {
    return (
      <EmptyState
        icon={Receipt}
        title="Factura no encontrada"
        primaryAction={{ label: "Volver a facturas", onClick: volver, variant: "outline" }}
      />
    );
  }

  const vencida = estadoVisible === "Vencida";
  const expediente = factura.expediente || factura.embarque_expediente || "—";

  return (
    <PortalPageShell>
      <DetailHeader
        backTo={volver}
        backLabel="Volver a Facturas"
        icon={<Receipt className="h-6 w-6 text-accent shrink-0" />}
        title={<span className="font-mono tabular-nums">{factura.numero}</span>}
        subtitle={
          <>
            {factura.cliente_nombre} • Exp: <span className="font-mono">{expediente}</span>
          </>
        }
        badge={
          <>
            {estadoVisible && <StatusBadge domain="factura" status={estadoVisible} showIcon />}
            {vencida && <AlertTriangle className="h-4 w-4 text-destructive" />}
          </>
        }
        trailing={
          <div className="text-right shrink-0">
            <p className="text-body text-muted-foreground">Total</p>
            <p className="text-kpi tabular-nums text-accent">
              {formatCurrency(factura.total, factura.moneda)}
            </p>
          </div>
        }
      />



      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        {factura.factura_pdf_url && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void descargar(factura.factura_pdf_url, "pdf")}
            className="col-span-1 sm:flex-initial"
          >
            <FileText className="h-4 w-4 mr-1.5 text-destructive" /> Descargar PDF
          </Button>
        )}
        {factura.factura_xml_url && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void descargar(factura.factura_xml_url, "xml")}
            className="col-span-1 sm:flex-initial"
          >
            <FileCode2 className="h-4 w-4 mr-1.5 text-info" /> Descargar XML
          </Button>
        )}
        {factura.embarque_id && (
          <Button variant="outline" size="sm" asChild className="col-span-2 sm:col-span-1 sm:flex-initial">
            <Link to={`/portal/embarques/${factura.embarque_id}`}>
              <Ship className="h-4 w-4 mr-1.5" /> Ver embarque
            </Link>
          </Button>
        )}
      </div>

      <PortalFacturaResumenCard factura={{ ...factura, expediente }} />

      <PortalFacturaConceptosTable
        snapshot={factura.snapshot_emision}
        moneda={factura.moneda}
        pdfDisponible={Boolean(factura.factura_pdf_url)}
      />

      <PortalFacturaPagosCard
        facturaId={factura.id}
        totalFactura={Number(factura.total)}
        moneda={factura.moneda}
        estadoFactura={factura.estado}
      />

    </PortalPageShell>
  );
}
