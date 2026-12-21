/** FacturaDetalleView — vista pura de la factura ya resuelta. */
import { esFacturaVigenteParaOperar } from "../../domain/facturaVigencia";
import { PageContainer } from "@/components/shared/PageContainer";
import { InvoiceStatus } from "@/features/contabilidad";
import { FacturaRepConfirmModal } from "./FacturaRepConfirmModal";
import { useTimbrarRepConfirm } from "@/features/facturacion/hooks/useTimbrarRepConfirm";
import { FacturaDetalleFooterDialogs } from "@/features/facturacion/components/detalle/FacturaDetalleFooterDialogs";
import { FacturaDetalleActionsBar } from "@/features/facturacion/components/detalle/FacturaDetalleActionsBar";
import { FacturaDetalleHeader } from "@/features/facturacion/components/detalle/FacturaDetalleHeader";
import { FacturaDetalleModales } from "@/features/facturacion/components/detalle/FacturaDetalleModales";
import { FacturaDetalleBody } from "@/features/facturacion/components/detalle/FacturaDetalleBody";
import { FacturaDetalleBanners } from "@/features/facturacion/components/detalle/FacturaDetalleBanners";
import { DocumentoDetalleShell } from "@/components/shared/documento/DocumentoDetalleShell";
import { RefacturacionTrazabilidadSection } from "@/features/facturacion/components/refacturacion/RefacturacionTrazabilidadSection";
import { FacturaBitacoraCard } from "@/features/facturacion/components/detalle/FacturaBitacoraCard";

import { calcularDiasVencidoFactura } from "@/features/facturacion/domain/facturaAging";
import { buildKpisFactura } from "@/features/facturacion/domain/facturaKpis";
import type { FacturaDetalle } from "@/features/facturacion/services/detail";

import type { FacturaFlags } from "@/features/facturacion/domain/facturaFlags";
import type { useAcuseCancelacion } from "@/features/facturacion/hooks/useAcuseCancelacion";
import type { useTimbrarRep } from "@/features/facturacion/hooks/useTimbrarRep";
import type { useDescargarCfdi } from "@/features/facturacion/hooks/useDescargarCfdi";
import type { useConceptosFactura } from "@/features/facturacion/hooks/useConceptosFactura";
import type { useFacturaDetalleDialogs } from "@/features/facturacion/hooks/useFacturaDetalleDialogs";
import type { usePagosFactura } from "@/features/facturacion/hooks/usePagosFactura";

type AcuseState = ReturnType<typeof useAcuseCancelacion>;
type TimbrarRepMutation = ReturnType<typeof useTimbrarRep>;
type DescargarCfdiHandler = ReturnType<typeof useDescargarCfdi>;
type ConceptosVivos = NonNullable<ReturnType<typeof useConceptosFactura>["data"]>;
type PagosVivos = NonNullable<ReturnType<typeof usePagosFactura>["data"]>;
type PagoRep = PagosVivos[number];
type DialogsBundle = ReturnType<typeof useFacturaDetalleDialogs>;

function expedienteCabecera(factura: FacturaDetalle, conceptos: ConceptosVivos) {
  const guardado = factura.expediente?.trim();
  if (guardado || !factura.embarque_id) return guardado || "";
  return conceptos.find((c) =>
    c.embarque_id === factura.embarque_id && c.embarque_expediente?.trim(),
  )?.embarque_expediente ?? "";
}

interface FacturaDetalleViewProps {
  factura: FacturaDetalle;
  canEdit: boolean;
  puedeEmitir: boolean;
  flags: FacturaFlags;
  acuse: AcuseState;
  eliminando: boolean;
  conceptosVivos: ConceptosVivos;
  pagoRepPendiente: PagoRep | undefined;
  timbrarRep: TimbrarRepMutation;
  handleDownload: DescargarCfdiHandler;
  onEliminar: () => void;
  volverHref: string | (() => void);
  volverLabel: string;
  dialogs: DialogsBundle;
  saldo?: number;
  totalPagado?: number;
  /** P1: falló la lectura de pagos o notas de crédito (saldo no confiable). */
  saldoError?: boolean;
  onRetrySaldo?: () => void;
}

function dialogosHabilitados(dialogs: DialogsBundle, flags: FacturaFlags) {
  return {
    ...dialogs,
    pagoOpen: dialogs.pagoOpen && flags.puedeRegistrarPago,
    cancelarOpen: dialogs.cancelarOpen && flags.puedeCancelarCfdi,
    sustituirOpen: dialogs.sustituirOpen && flags.puedeCancelarCfdi,
  };
}

export function FacturaDetalleView(props: FacturaDetalleViewProps) {
  const {
    factura, canEdit, puedeEmitir, flags, acuse, eliminando, conceptosVivos,
    pagoRepPendiente, timbrarRep, handleDownload, onEliminar,
    volverHref, volverLabel, dialogs,
  } = props;
  const { sinTimbrar, puedeEditarBorrador, puedeEliminarBorrador } = flags;
  const {
    pagoOpen, setPagoOpen, timbrarOpen, setTimbrarOpen,
    enviarOpen, setEnviarOpen, sustituirOpen, setSustituirOpen,
    refacturarOpen, setRefacturarOpen,
    cancelarOpen, setCancelarOpen, eliminarOpen, setEliminarOpen,
    consultarOpen, setConsultarOpen,
    recordatorioOpen, setRecordatorioOpen,
  } = dialogosHabilitados(dialogs, flags);
  const saldoFactura = Number(props.saldo ?? 0);
  const vigente = esFacturaVigenteParaOperar(factura);

  const acuseCancelacionStatus = factura.acuse_cancelacion_status ?? null;
  const cancellationStatus = factura.cancellation_status ?? null;
  const repConfirm = useTimbrarRepConfirm(vigente, canEdit, pagoRepPendiente, timbrarRep);
  const abrirSiVigente = (setter: (v: boolean) => void) => () => { if (vigente) setter(true); };

  return (
    <PageContainer>
      <InvoiceStatus id={factura.id} kind="sale" />
      <DocumentoDetalleShell
        kpis={buildKpisFactura(factura, props.saldo, props.totalPagado)}
        header={
          <FacturaDetalleHeader
            volverHref={volverHref}
            volverLabel={volverLabel}
            numero={factura.numero}
            estado={factura.estado}
            acuseCancelacionStatus={acuseCancelacionStatus}
            cancellationStatus={cancellationStatus}
            sinTimbrar={sinTimbrar}
            expediente={expedienteCabecera(factura, conceptosVivos)}
            embarqueId={factura.embarque_id}
            proformaId={factura.proforma_id}
            proformaNumero={factura.proformas?.numero ?? null}
            clienteNombre={factura.cliente_nombre}
            fechaEmision={factura.fecha_emision}
            ambiente={factura.ambiente}
            actions={
              <FacturaDetalleActionsBar
                factura={factura}
                canEdit={canEdit && vigente}
                puedeEmitir={puedeEmitir && vigente}
                flags={flags}
                acuse={acuse}
                eliminando={eliminando}
                puedeEliminarBorrador={puedeEliminarBorrador}
                timbrarRepPending={timbrarRep.isPending}
                onTimbrar={abrirSiVigente(setTimbrarOpen)}
                onEnviarEmail={abrirSiVigente(setEnviarOpen)}
                onRegistrarPago={abrirSiVigente(setPagoOpen)}
                onTimbrarRep={repConfirm.solicitar}
                onSustituir={abrirSiVigente(setSustituirOpen)}
                onRefacturar={abrirSiVigente(setRefacturarOpen)}
                onCancelar={abrirSiVigente(setCancelarOpen)}
                onEliminar={abrirSiVigente(setEliminarOpen)}
                onConsultar={abrirSiVigente(setConsultarOpen)}
                onDownload={handleDownload}
              />
            }
          />
        }
        banners={
          <FacturaDetalleBanners
            factura={factura}
            saldoError={props.saldoError}
            onRetrySaldo={props.onRetrySaldo}
            saldo={saldoFactura}
            totalPagado={props.totalPagado}
          />
        }
        rail={<FacturaBitacoraCard facturaId={factura.id} />}
      >
        <FacturaDetalleBody
          factura={factura}
          canEdit={canEdit && vigente}
          puedeEditarBorrador={puedeEditarBorrador}
          conceptosVivos={conceptosVivos}
          onRegistrarPago={() => { if (vigente) setPagoOpen(true); }}
          saldo={saldoFactura}
          saldoError={props.saldoError}
          estaCancelada={flags.estaCancelada}
          canEnviarRecordatorio={canEdit && vigente}
          onEnviarRecordatorio={() => { if (vigente) setRecordatorioOpen(true); }}
        />
        <RefacturacionTrazabilidadSection facturaId={factura.id} />
      </DocumentoDetalleShell>

      {vigente && <FacturaDetalleModales
        factura={factura}
        pagoOpen={pagoOpen} setPagoOpen={setPagoOpen}
        timbrarOpen={timbrarOpen} setTimbrarOpen={setTimbrarOpen}
        enviarOpen={enviarOpen} setEnviarOpen={setEnviarOpen}
        sustituirOpen={sustituirOpen} setSustituirOpen={setSustituirOpen}
        cancelarOpen={cancelarOpen} setCancelarOpen={setCancelarOpen}
        refacturarOpen={refacturarOpen} setRefacturarOpen={setRefacturarOpen}
      />}

      {vigente && <FacturaDetalleFooterDialogs
        facturaId={factura.id} numero={factura.numero}
        eliminarOpen={eliminarOpen} setEliminarOpen={setEliminarOpen} eliminando={eliminando} onEliminar={onEliminar}
        consultarOpen={consultarOpen} setConsultarOpen={setConsultarOpen}
        recordatorioOpen={recordatorioOpen} setRecordatorioOpen={setRecordatorioOpen}
        recordatorio={{
          factura_id: factura.id, numero: factura.numero, total: Number(factura.total ?? 0), saldo: saldoFactura,
          moneda: factura.moneda, dias_vencido: calcularDiasVencidoFactura(factura.fecha_vencimiento) ?? 0,
          fecha_vencimiento: factura.fecha_vencimiento, cliente_nombre: factura.cliente_nombre,
        }}
      />}
      {vigente && (
        <FacturaRepConfirmModal
          open={repConfirm.open} onOpenChange={repConfirm.setOpen}
          factura={factura} pago={pagoRepPendiente}
          timbrarRep={timbrarRep} onConfirm={repConfirm.confirmar}
        />
      )}
    </PageContainer>
  );
}

