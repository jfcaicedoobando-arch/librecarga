/**
 * Modales de notas de crédito de una factura (timbrar, crear, reenviar, cancelar).
 * Extraído de `FacturaNotasCreditoSeccion` para respetar Power-of-10 y límite de complejidad.
 */
import { DialogCrearNotaCredito } from "@/features/facturacion/components/DialogCrearNotaCredito";
import { DialogEnviarCfdi } from "@/features/facturacion/components/DialogEnviarCfdi";
import { DialogCancelarNotaCredito } from "@/features/facturacion/components/DialogCancelarNotaCredito";
import { DialogConfirmarTimbradoRapido } from "@/features/facturacion/components/DialogConfirmarTimbradoRapido";
import type { NotaCreditoRow } from "./FacturaNotasCreditoTable";
import type { ConceptoNotaCredito } from "@/features/facturacion/services/notasCredito";
import type { MotivoCancelacionSat } from "@/features/facturacion/services/facturapi";
import type { Moneda } from "@/features/facturacion/types";

export interface FacturaContextoNc {
  facturaId: string;
  facturaNumero: string;
  fechaFactura?: string | null;
  monedaFactura: Moneda;
  tipoCambioFactura: number;
  saldoFactura: number;
  uuidFacturaOriginal: string | null;
  conceptosSugeridos: ConceptoNotaCredito[];
  cuadreAgrupado: boolean;
  facturaCobrada: boolean;
  formaPagoCobro: string | null;
  clienteNombre?: string | null;
  rfcCliente?: string | null;
  organizationId?: string | null;
  ambienteOrg?: "sandbox" | "live" | null;
}

export interface ModalesNcEstado {
  openCrear: boolean;
  setOpenCrear: (v: boolean) => void;
  emailNcId: string | null;
  setEmailNcId: (v: string | null) => void;
  cancelarNcId: string | null;
  setCancelarNcId: (v: string | null) => void;
  notaATimbrar?: NotaCreditoRow;
  notaACancelar?: NotaCreditoRow;
  timbrando: boolean;
  cancelando: boolean;
  onConfirmTimbrar: () => Promise<void>;
  onCloseTimbrar: () => void;
  onConfirmCancelar: (motivo: MotivoCancelacionSat, sustituyeUuid?: string) => void;
}

interface Props {
  canEdit: boolean;
  soloLectura?: boolean;
  factura: FacturaContextoNc;
  modales: ModalesNcEstado;
}

function folioFiscal(nota?: NotaCreditoRow) {
  if (!nota) return undefined;
  return nota.folio_fiscal != null ? `${nota.serie ?? ""}${nota.folio_fiscal}` : nota.folio;
}

export function FacturaNotasCreditoModales({ canEdit, soloLectura, factura, modales }: Props) {
  const { notaATimbrar, notaACancelar } = modales;
  return (
    <>
      <DialogConfirmarTimbradoRapido
        open={canEdit && !!notaATimbrar}
        onOpenChange={(o) => { if (!o && !modales.timbrando) modales.onCloseTimbrar(); }}
        titulo={`Timbrar nota de crédito ${folioFiscal(notaATimbrar) ?? ""}`}
        ambiente={notaATimbrar?.ambiente ?? factura.ambienteOrg}
        cliente={factura.clienteNombre ?? `Factura ${factura.facturaNumero}`}
        rfc={factura.rfcCliente}
        total={Number(notaATimbrar?.monto ?? 0)}
        moneda={notaATimbrar?.moneda ?? factura.monedaFactura}
        isPending={modales.timbrando}
        onConfirm={modales.onConfirmTimbrar}
      />
      <DialogCrearNotaCredito
        open={canEdit && modales.openCrear}
        onOpenChange={modales.setOpenCrear}
        facturaId={factura.facturaId}
        facturaNumero={factura.facturaNumero}
        fechaFactura={factura.fechaFactura}
        monedaFactura={factura.monedaFactura}
        tipoCambioFactura={factura.tipoCambioFactura}
        saldoFactura={factura.saldoFactura}
        uuidFacturaOriginal={factura.uuidFacturaOriginal}
        conceptosSugeridos={factura.conceptosSugeridos}
        cuadreAgrupado={factura.cuadreAgrupado}
        facturaCobrada={factura.facturaCobrada}
        clienteNombre={factura.clienteNombre}
        rfcCliente={factura.rfcCliente}
        organizationId={factura.organizationId}
        formaPagoCobro={factura.formaPagoCobro}
      />
      <DialogEnviarCfdi
        open={!soloLectura && !!modales.emailNcId}
        onOpenChange={(o) => !o && modales.setEmailNcId(null)}
        notaCreditoId={modales.emailNcId ?? undefined}
        titulo="Reenviar nota de crédito"
      />
      <DialogCancelarNotaCredito
        key={modales.cancelarNcId ?? "cerrado"}
        open={canEdit && !!notaACancelar}
        folio={folioFiscal(notaACancelar)}
        onOpenChange={(o) => !o && modales.setCancelarNcId(null)}
        loading={modales.cancelando}
        onConfirm={modales.onConfirmCancelar}
      />
    </>
  );
}
