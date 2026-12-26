/**
 * Pestañas del detalle de factura de proveedor: reutiliza las secciones ya
 * existentes, repartidas por tema (estilo Odoo).
 * v13.350.0: nombres, orden y contadores en espejo con facturas emitidas
 * (Conceptos · Pagos · Proveedor y datos fiscales · Notas de crédito · Documentos).
 */
import { useState } from "react";
import { DocumentoTabs, type DocumentoTabItem } from "@/components/shared/documento/DocumentoTabs";
import { CorregirPagoProveedor } from "@/features/cxp/components/CorregirPagoProveedor";
import { DialogEditarPagoProveedor } from "@/features/cxp/components/DialogEditarPagoProveedor";
import type { PagoEditable } from "@/features/cxp/hooks/usePagoProveedorForm";
import { InfoFacturaSection } from "@/features/cxp/components/InfoFacturaSection";
import { ConceptosFacturaSection } from "@/features/cxp/components/ConceptosFacturaSection";
import { NotasCreditoSection } from "@/features/cxp/components/NotasCreditoSection";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { documentaInvoice, revisaBanco } from "@/lib/conciliacion2027";
import { DocumentosProveedorSection } from "@/features/cxp/components/detalle/DocumentosProveedorSection";
import { BitacoraTesoreriaSection } from "@/features/cxp/components/BitacoraTesoreriaSection";
import { ConciliacionTesoreriaSection } from "@/features/cxp/components/ConciliacionTesoreriaSection";
import { AnticiposAplicadosSection, AnticipoDisponibleAviso } from "@/features/anticipos-proveedor";
import { PagosTable } from "@/features/cxp/components/DialogDetallePagosProveedor.sections";
import { useConceptosCfdiFactura } from "@/features/cxp/hooks/useConceptosCfdiFactura";
import { useNotasCreditoFactura } from "@/features/cxp/hooks/useNotasCreditoProveedor";
import type { usePagosProveedor } from "@/features/cxp/hooks/usePagosProveedor";
import type { FacturaCxP } from "@/features/cxp/services";

type PagoRow = Parameters<typeof PagosTable>[0]["pagos"][number];

interface Props {
  factura: FacturaCxP;
  consultaPagos: Pick<ReturnType<typeof usePagosProveedor>, "data" | "isLoading" | "isError" | "isFetching" | "refetch">;
  canEdit: boolean;
  onEliminarPago: (id: string) => void;
}

function edicionConceptos(f: Props["factura"], canEdit: boolean) {
  if (!canEdit) return undefined;
  return {
    folio: f.folio_proveedor || f.folio_interno,
    subtotal: f.subtotal,
    uuidFiscal: f.uuid_fiscal,
    archivoXmlUrl: f.archivo_xml_url,
    estado: f.estado,
    pagado: f.pagado,
  };
}

function countIfReady(loading: boolean, error: boolean, len: number) {
  return loading || error ? undefined : len;
}

function puedeEditarPago(permiso: boolean, piloto: boolean | null, role: Parameters<typeof revisaBanco>[0]) {
  return permiso && (piloto === false || (piloto === true && revisaBanco(role)));
}

export function FacturaProveedorTabs({
  factura: f, consultaPagos, canEdit, onEliminarPago,
}: Props) {
  const { role, canPagarProveedor } = usePermissions();
  const editarPagos = canEdit && canPagarProveedor;
  const piloto = usePilotoBancario();
  const corregir = puedeEditarPago(editarPagos, piloto, role);
  const [pagoEditar, setPagoEditar] = useState<PagoEditable | null>(null);
  const { data: conceptos = [], isLoading: cargandoConceptos, isError: errorConceptos } = useConceptosCfdiFactura(f.id);
  const consultaNotas = useNotasCreditoFactura(f.id);
  const { data: pagos = [], isLoading, isError, isFetching, refetch } = consultaPagos;

  const tabs: DocumentoTabItem[] = [
    {
      id: "conceptos",
      label: "Conceptos",
      count: countIfReady(cargandoConceptos, errorConceptos, conceptos.length),
      content: (
        <ConceptosFacturaSection
          facturaId={f.id}
          moneda={f.moneda}
          iva={f.iva}
          ieps={f.ieps}
          retenciones={f.retenciones}
          total={f.total}
          edicion={edicionConceptos(f, canEdit)}
        />
      ),
    },
    {
      id: "pagos",
      label: "Pagos",
      count: countIfReady(isLoading, isError, pagos.length),
      content: (
        <>
          <PagosTable
            pagos={pagos}
            isLoading={isLoading}
            isError={isError}
            retrying={isFetching}
            onRetry={() => void refetch()}
            canEdit={editarPagos}
            pilotoBancario={piloto === true}
            onEliminarPago={onEliminarPago}
            onEditarPago={corregir ? (p) => setPagoEditar(aPagoEditable(p)) : undefined}
          />
          <AnticipoDisponibleAviso
            proveedorId={f.proveedor_id}
            facturaId={f.id}
            facturaFechaEmision={f.fecha_emision}
            folioFactura={f.folio_proveedor || f.folio_interno}
            importes={{
              subtotal: f.subtotal,
              iva: f.iva,
              ieps: f.ieps,
              retenciones: f.retenciones,
              total: f.total,
              pagado: f.pagado,
              notasCredito: f.notas_credito,
              saldo: f.saldo,
              moneda: f.moneda,
            }}
            canEdit={editarPagos}
            facturaEmbarqueId={f.embarque_id}
            facturaExpediente={f.embarque_expediente}
          />

          <AnticiposAplicadosSection facturaId={f.id} />
          <ConciliacionTesoreriaSection facturaId={f.id} monedaFactura={f.moneda} />
          <BitacoraTesoreriaSection
            facturaId={f.id}
            monedaFactura={f.moneda}
            folio={f.folio_proveedor || f.folio_interno}
            proveedor={f.proveedor_nombre}
          />
        </>
      ),
    },
    {
      id: "fiscal",
      label: "Proveedor y datos fiscales",
      content: <InfoFacturaSection factura={f} canEdit={canEdit} />,
    },
    {
      id: "notas-credito",
      label: "Notas de crédito",
      count: consultaNotas.isLoading || consultaNotas.isError ? undefined : consultaNotas.data?.length,
      content: (
        <NotasCreditoSection
          facturaId={f.id}
          monedaFactura={f.moneda}
          saldoFactura={f.saldo}
          canEdit={canEdit}
          consultaNotas={consultaNotas}
        />
      ),
    },
    ...(!(piloto && documentaInvoice(role)) && f.proveedor_origen === "Extranjero" && !f.uuid_fiscal
      ? []
      : [{
          id: "documentos",
          label: "Documentos",
          content: <DocumentosProveedorSection factura={f} canEdit={canEdit} piloto={piloto === true} />,
        }]),
  ];

  return (
    <>
      <DocumentoTabs tabs={tabs} className="[&_[role=tablist]]:flex-wrap [&_[role=tablist]+div[aria-hidden]]:hidden" />
      <EditorPago factura={f} pago={pagoEditar} permitido={corregir} piloto={piloto} cerrar={() => setPagoEditar(null)} />
    </>
  );
}

function EditorPago({ factura, pago, permitido, piloto, cerrar }: {
  factura: FacturaCxP; pago: PagoEditable | null; permitido: boolean; piloto: boolean | null; cerrar: () => void;
}) {
  if (permitido && piloto && pago?.cuenta_bancaria_id) {
    return <CorregirPagoProveedor pago={pago} factura={factura} cerrar={cerrar} />;
  }
  return <DialogEditarPagoProveedor open={permitido && piloto !== null && pago !== null}
    onOpenChange={o => !o && cerrar()} factura={factura} pago={pago} />;
}

/** Normaliza la fila de la tabla al contrato del formulario de edición. */
function aPagoEditable(p: PagoRow): PagoEditable {
  return {
    id: p.id,
    fecha_pago: p.fecha_pago,
    monto: Number(p.monto),
    moneda: p.moneda as PagoEditable["moneda"],
    tipo_cambio_usd: p.tipo_cambio_usd != null ? Number(p.tipo_cambio_usd) : null,
    metodo_pago: p.metodo_pago,
    referencia: p.referencia ?? null,
    notas: p.notas ?? null,
    cuenta_bancaria_id: p.cuenta_bancaria_id ?? null,
    diferencia_cambiaria_mxn:
      p.diferencia_cambiaria_mxn != null ? Number(p.diferencia_cambiaria_mxn) : null,
    updated_at: p.updated_at ?? null,
  };
}
