/**
 * Pestañas del detalle de proforma, en espejo con facturas emitidas y
 * recibidas: Conceptos · Cliente y datos generales · Facturación.
 */
import { FileText } from "lucide-react";
import EmptyState from "@/components/empty/EmptyState";
import { DocumentoTabs, type DocumentoTabItem } from "@/components/shared/documento/DocumentoTabs";
import { ProformaConceptosCard } from "@/features/proformas/components/detalle/ProformaConceptosCard";
import { ProformaDatosGeneralesCard } from "@/features/proformas/components/detalle/ProformaDatosGeneralesCard";
import { ClienteBillToCard } from "@/features/proformas/components/detalle/ClienteBillToCard";
import { EmbarqueDatosCard } from "@/features/proformas/components/detalle/EmbarqueDatosCard";
import {
  FacturaAsociadaCard,
  NotasCard,
} from "@/features/proformas/components/ProformaDetalleCards";
import type { calcularTotalesProforma } from "@/features/proformas/domain/proforma";
import type { ProformaDetalleFull } from "@/features/proformas/services";
import type { ConceptoProformaDocumento } from "@/features/proformas/domain/proformaFiscal";
import type { BloqueFiscalCotizacion } from "@/features/cotizacion/domain/snapshotFiscalCotizacion";

type Totales = ReturnType<typeof calcularTotalesProforma>;

interface Props {
  proforma: ProformaDetalleFull;
  conceptos: ConceptoProformaDocumento[];
  totales: Totales;
  emptyConceptos: string;
  bloquesFiscales?: BloqueFiscalCotizacion[];
}

export function ProformaTabs({ proforma, conceptos, totales, emptyConceptos, bloquesFiscales }: Props) {
  const facturas = proforma.facturas_asociadas ?? [];
  const clienteFull = proforma.cliente_full ?? null;
  const embarqueFull = proforma.embarque_full ?? null;
  const mostrarEmbarque = !!embarqueFull && !proforma.es_consolidada;

  const tabs: DocumentoTabItem[] = [
    {
      id: "conceptos",
      label: "Conceptos",
      count: conceptos.length,
      content: (
        <ProformaConceptosCard
          conceptos={conceptos}
          totales={totales}
          emptyMessage={emptyConceptos}
          bloquesFiscales={bloquesFiscales}
        />
      ),
    },
    {
      id: "fiscal",
      label: "Cliente y datos generales",
      content: (
        <>
          <ProformaDatosGeneralesCard
            fechaEmision={proforma.fecha_emision}
            diasCredito={proforma.dias_credito}
            diasCreditoCliente={clienteFull?.dias_credito}
            folioFacturaExterna={proforma.folio_factura_externa}
            blMaster={proforma.bl_master}
          />
          <ClienteBillToCard
            cliente={clienteFull}
            clienteNombreFallback={proforma.cliente_nombre}
            clienteId={proforma.cliente_id}
          />
          {mostrarEmbarque && (
            <EmbarqueDatosCard
              embarque={embarqueFull}
              embarqueId={proforma.embarque_id}
              expediente={proforma.expediente}
            />
          )}
          <NotasCard notas={proforma.notas} />
        </>
      ),
    },
    {
      id: "facturacion",
      label: "Facturación",
      count: facturas.length,
      content:
        facturas.length > 0 ? (
          <FacturaAsociadaCard facturas={facturas} />
        ) : (
          <EmptyState
            icon={FileText}
            title="Sin facturas asociadas"
            description="Esta proforma aún no tiene facturas asociadas."
          />
        ),
    },
  ];

  return <DocumentoTabs tabs={tabs} />;
}
