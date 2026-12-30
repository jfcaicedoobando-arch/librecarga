/**
 * FacturaDetalleBody — cuerpo de la factura emitida.
 * v13.350.0: pestañas en espejo con facturas recibidas — Conceptos ·
 * Cliente y datos fiscales · Cobros · Notas de crédito · Documentos.
 */
import { esFacturaVigenteParaOperar } from "../../domain/facturaVigencia";
import { FacturaResumenCard } from "@/features/facturacion/components/detalle/FacturaResumenCard";
import { FacturaReceptorCard } from "@/features/facturacion/components/detalle/FacturaReceptorCard";
import { FacturaTimbradoCard } from "@/features/facturacion/components/detalle/FacturaTimbradoCard";
import { FacturaConceptosTable } from "@/features/facturacion/components/detalle/FacturaConceptosTable";
import { CfdiExterno } from "./CfdiExterno";
import { ContextoExterno } from "./contextoExterno";
import { VigenciaFactura } from "./FuenteFiscal";
import { PropuestaRepMcp } from "./PropuestaRepMcp";
import { FacturaPagosSection } from "@/features/facturacion/components/detalle/FacturaPagosSection";

import { FacturaNotasCreditoSeccion } from "@/features/facturacion/components/detalle/FacturaNotasCreditoSeccion";
import { FacturaDocumentosSection } from "@/features/facturacion/components/detalle/FacturaDocumentosSection";
import { FacturaDetalleEditableSections } from "@/features/facturacion/components/detalle/FacturaDetalleEditableSections";
import { usePagosFactura } from "@/features/facturacion/hooks";
import { useNotasCreditoDeFactura } from "@/features/facturacion/hooks/useNotasCreditoDeFactura";

import { DocumentoTabs, type DocumentoTabItem } from "@/components/shared/documento/DocumentoTabs";
import type { FacturaDetalle } from "@/features/facturacion/services/detail";
import type { useConceptosFactura } from "@/features/facturacion/hooks/useConceptosFactura";

type ConceptosVivos = NonNullable<ReturnType<typeof useConceptosFactura>["data"]>;

function resolverTcFacturaNc(moneda: string, tcRaw: unknown): number {
  if (moneda === "MXN") return 1;
  const n = Number(tcRaw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

interface FacturaDetalleBodyProps {
  factura: FacturaDetalle;
  canEdit: boolean;
  puedeRevisarRep?: boolean;
  puedeEditarBorrador: boolean;
  conceptosVivos: ConceptosVivos;
  onRegistrarPago: () => void;
  saldo?: number;
  estaCancelada?: boolean;
  canEnviarRecordatorio?: boolean;
  onEnviarRecordatorio?: () => void;
  /** P1: falló la lectura de pagos o NC aplicadas (saldo no confiable). */
  saldoError?: boolean;
}

function accionesDeOrigen(props: FacturaDetalleBodyProps, canEdit: boolean, vigente: boolean) {
  const { factura } = props;
  const externo = factura.externo;
  const panel = externo && (
    <CfdiExterno key={externo.revision} facturaId={factura.id} expediente={externo} migrada={factura}
      editable={canEdit && !props.saldoError} saldo={props.saldo ?? 0} />
  );

  const revisarRep = canEdit && props.puedeRevisarRep === true;
  return { externo, panel, revisarRep, editableNativo: canEdit && !externo, soloLectura: !vigente || !!externo };
}

export function FacturaDetalleBody(props: FacturaDetalleBodyProps) {
  const { factura, conceptosVivos, onRegistrarPago } = props;
  const vigente = esFacturaVigenteParaOperar(factura);
  const canEdit = props.canEdit && vigente;
  const puedeEditarBorrador = props.puedeEditarBorrador && vigente;
  const { data: pagos, isLoading: cargandoPagos, isError: errorPagos } = usePagosFactura(factura.id);
  const { data: notasCredito, isLoading: cargandoNotas, isError: errorNotas } = useNotasCreditoDeFactura(factura.id);

  const { externo, panel, revisarRep, editableNativo, soloLectura } = accionesDeOrigen(props, canEdit, vigente);

  const tabs: DocumentoTabItem[] = [
    {
      id: "conceptos",
      keepMounted: puedeEditarBorrador,
      label: "Conceptos",
      count: conceptosVivos.length,
      content: (
        <>
          <FacturaDetalleEditableSections
            factura={factura}
            canEdit={canEdit}
            puedeEditarBorrador={puedeEditarBorrador}
            conceptosVivos={conceptosVivos}
          />
          {!puedeEditarBorrador && (
            <FacturaConceptosTable
              snapshot={factura.snapshot_emision}
              moneda={factura.moneda}
              conceptos={conceptosVivos}
              subtotal={Number(factura.subtotal)}
              iva={Number(factura.iva)}
              total={Number(factura.total)}
              retIsr={factura.ret_isr}
              retIva={factura.ret_iva}
            />
          )}
        </>
      ),
    },
    {
      id: "fiscal",
      label: "Cliente y datos fiscales",
      content: (
        <>
          {panel}
          {!!factura.cliente_id && (
            <FacturaReceptorCard
              clienteId={factura.cliente_id}
              clienteNombre={factura.cliente_nombre}
              rfcFactura={factura.rfc_cliente}
            />
          )}
          <VigenciaFactura factura={factura} />
          <FacturaResumenCard
            factura={factura}
            saldo={props.saldo}
            estaCancelada={props.estaCancelada}
            canEnviarRecordatorio={props.canEnviarRecordatorio && vigente}
            onEnviarRecordatorio={props.onEnviarRecordatorio}
          />
          {factura.uuid_fiscal && (
            <FacturaTimbradoCard
              uuidFiscal={factura.uuid_fiscal}
              folioFiscal={factura.folio_fiscal}
              serie={factura.serie}
              usoCfdi={factura.uso_cfdi}
              formaPago={factura.forma_pago}
              metodoPago={factura.metodo_pago}
              ambiente={factura.ambiente}
            />
          )}
        </>
      ),
    },
    {
      id: "cobros",
      label: "Cobros",
      count: cargandoPagos || errorPagos ? undefined : pagos?.length,
      content: (
        <>
          {panel}
          <VigenciaFactura factura={factura} />
          {!externo && <PropuestaRepMcp pagos={pagos} cargando={cargandoPagos} error={errorPagos} organizacion={factura.organization_id}
            factura={factura.id} editable={revisarRep} />}
          <FacturaPagosSection
            facturaId={factura.id}
            facturaNumero={factura.numero}
            organizationId={factura.organization_id}
            clienteNombre={factura.cliente_nombre}
            rfcCliente={factura.rfc_cliente}
            totalFactura={Number(factura.total)}
            moneda={factura.moneda}
            estadoFactura={factura.estado}
            canEdit={editableNativo}
            soloLectura={soloLectura}
            onRegistrarPago={onRegistrarPago}
          />
        </>
      ),
    },
    {
      id: "notas-credito",
      label: "Notas de crédito",
      count: cargandoNotas || errorNotas ? undefined : notasCredito?.length,
      content: (
        <>
          {panel}
          <FacturaNotasCreditoSeccion
            facturaId={factura.id}
            facturaNumero={factura.numero}
            fechaFactura={factura.fecha_emision}
            monedaFactura={factura.moneda}
            tipoCambioFactura={resolverTcFacturaNc(factura.moneda, factura.tipo_cambio)}
            saldoFactura={Number(props.saldo ?? factura.total)}
            saldoError={props.saldoError}
            uuidFacturaOriginal={factura.uuid_fiscal ?? null}
            snapshotEmision={factura.snapshot_emision}
            clienteNombre={factura.cliente_nombre}
            rfcCliente={factura.rfc_cliente}
            organizationId={factura.organization_id}
            canEdit={editableNativo}
            soloLectura={soloLectura}
          />
        </>
      ),
    },
    {
      id: "documentos",
      label: "Documentos",
      content: <FacturaDocumentosSection factura={factura} />,
    },
  ];

  return <ContextoExterno.Provider value={externo}>
    <DocumentoTabs key={`${factura.organization_id}:${factura.id}:${vigente}`} className="lc-workspace" tabs={tabs} />
  </ContextoExterno.Provider>;
}
