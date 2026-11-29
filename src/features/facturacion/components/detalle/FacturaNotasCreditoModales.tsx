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

interface Props {
  canEdit: boolean;
  soloLectura?: boolean;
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

function folioFiscal(nota?: NotaCreditoRow) {
  if (!nota) return undefined;
  return nota.folio_fiscal != null ? `${nota.serie ?? ""}${nota.folio_fiscal}` : nota.folio;
}

export function FacturaNotasCreditoModales(p: Props) {
  const { canEdit, soloLectura, notaATimbrar, notaACancelar } = p;
  return (
    <>
      <DialogConfirmarTimbradoRapido
        open={canEdit && !!notaATimbrar}
        onOpenChange={(o) => { if (!o && !p.timbrando) p.onCloseTimbrar(); }}
        titulo={`Timbrar nota de crédito ${folioFiscal(notaATimbrar) ?? ""}`}
        ambiente={notaATimbrar?.ambiente ?? p.ambienteOrg}
        cliente={p.clienteNombre ?? `Factura ${p.facturaNumero}`}
        rfc={p.rfcCliente}
        total={Number(notaATimbrar?.monto ?? 0)}
        moneda={notaATimbrar?.moneda ?? p.monedaFactura}
        isPending={p.timbrando}
        onConfirm={p.onConfirmTimbrar}
      />
      <DialogCrearNotaCredito
        open={canEdit && p.openCrear}
        onOpenChange={p.setOpenCrear}
        facturaId={p.facturaId}
        facturaNumero={p.facturaNumero}
        fechaFactura={p.fechaFactura}
        monedaFactura={p.monedaFactura}
        tipoCambioFactura={p.tipoCambioFactura}
        saldoFactura={p.saldoFactura}
        uuidFacturaOriginal={p.uuidFacturaOriginal}
        conceptosSugeridos={p.conceptosSugeridos}
        cuadreAgrupado={p.cuadreAgrupado}
        facturaCobrada={p.facturaCobrada}
        clienteNombre={p.clienteNombre}
        rfcCliente={p.rfcCliente}
        organizationId={p.organizationId}
        formaPagoCobro={p.formaPagoCobro}
      />
      <DialogEnviarCfdi
        open={!soloLectura && !!p.emailNcId}
        onOpenChange={(o) => !o && p.setEmailNcId(null)}
        notaCreditoId={p.emailNcId ?? undefined}
        titulo="Reenviar nota de crédito"
      />
      <DialogCancelarNotaCredito
        key={p.cancelarNcId ?? "cerrado"}
        open={canEdit && !!notaACancelar}
        folio={folioFiscal(notaACancelar)}
        onOpenChange={(o) => !o && p.setCancelarNcId(null)}
        loading={p.cancelando}
        onConfirm={p.onConfirmCancelar}
      />
    </>
  );
}
