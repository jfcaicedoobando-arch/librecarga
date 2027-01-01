/** Estado y acciones del REP en el historial de pagos. */
import { useContext } from "react";
import { ContextoExterno } from "./contextoExterno";
import { Eye, RotateCw, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FacturaDownloadButton } from "@/features/facturacion/components/FacturaDownloadButton";
import { CfdiEstadoBadge } from "@/features/facturacion/components/CfdiEstadoBadge";
import { useTimbrarRep } from "@/features/facturacion/hooks";
import { useConsultarRep } from "@/features/facturacion/hooks/useConsultarRep";
import { Hint } from "@/components/shared/Hint";
import { PagoRepConfirmDialog } from "./FacturaRepConfirmModal";
import { PagoRepRecuperacion } from "./PagoRepRecuperacion";
import { useConfirmacionRepFila } from "@/features/facturacion/hooks/useConfirmacionRepFila";

interface Props {
  pagoId: string;
  uuidRep?: string;
  facturaId?: string;
  organizationId?: string | null;
  clienteNombre?: string;
  rfcCliente?: string | null;
  monto?: number;
  moneda?: string;
  estadoRep: string | null;
  serieRep: string | null;
  folioRep: number | string | null;
  cancellationStatus?: string | null;
  facturapiRepId?: string | null;
  facturapiRepClaimAt?: string | null;
  canEdit?: boolean;
  soloLectura?: boolean;
  onPreview: (pagoId: string, label: string, uuidRep?: string) => void;
}

function PagoRepReintentoBadge({
  repCancelado, puedeMutar, isPending, onSolicitar, confirmDialog,
}: {
  repCancelado: boolean;
  puedeMutar: boolean;
  isPending: boolean;
  onSolicitar: (e: React.MouseEvent) => void;
  confirmDialog: React.ReactNode;
}) {
  const label = repCancelado
    ? "Re-timbrar REP (el cancelado queda archivado como antecedente)"
    : "Reintentar timbrado del REP";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <CfdiEstadoBadge tono={repCancelado ? "cancelada" : "borrador"}>
        {repCancelado ? "REP cancelado" : "REP con error"}
      </CfdiEstadoBadge>
      {puedeMutar && (
        <Hint label={label}>
          <span className="inline-flex">
            <Button
              variant="outline" size="icon" className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0"
              aria-label={label} disabled={isPending} onClick={onSolicitar}
            >
              <RotateCw className={`h-3 w-3 ${isPending ? "animate-spin" : ""}`} />
            </Button>
          </span>
        </Hint>
      )}
      {confirmDialog}
    </div>
  );
}

function PagoRepEnTramite({
  puedeMutar, isPending, onConsultar,
}: {
  puedeMutar: boolean;
  isPending: boolean;
  onConsultar: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <CfdiEstadoBadge tono="borrador" className="whitespace-normal">Cancelación en trámite</CfdiEstadoBadge>
      {puedeMutar && <Hint label="Actualizar estado ante el SAT">
        <span className="inline-flex">
          <Button
            variant="outline" size="icon" className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0"
            aria-label="Actualizar estado ante el SAT"
            disabled={isPending}
            onClick={(e) => { e.stopPropagation(); if (puedeMutar && !isPending) onConsultar(); }}
          >
            <RefreshCw className={`h-3 w-3 ${isPending ? "animate-spin" : ""}`} />
          </Button>
        </span>
      </Hint>}
    </div>
  );
}

export function PagoRepCell({
  pagoId, uuidRep, facturaId, organizationId, clienteNombre, rfcCliente, monto, moneda,
  estadoRep, serieRep, folioRep, cancellationStatus, facturapiRepId, facturapiRepClaimAt, canEdit, onPreview, soloLectura,
}: Props) {
  const puedeMutar = !soloLectura && canEdit !== false;
  const repTimbrado = estadoRep === "Timbrado" && folioRep != null;
  const repCancelado = estadoRep === "Cancelado";
  const repError = estadoRep === "Error";
  const enTramite = ["pending", "verifying"].includes((cancellationStatus ?? "").toLowerCase());
  const timbrar = useTimbrarRep(facturaId);
  const consultar = useConsultarRep(facturaId);
  const { confirmOpen, setConfirmOpen, requiereRecuperar, solicitarTimbrado, confirmarTimbrado, confirmarLiberacion } =
    useConfirmacionRepFila(pagoId, facturapiRepId, repTimbrado, puedeMutar, timbrar);
  const confirmDialog = confirmOpen ? (
    <PagoRepConfirmDialog
      organizationId={organizationId}
      repCancelado={repCancelado}
      clienteNombre={clienteNombre}
      rfcCliente={rfcCliente}
      monto={monto}
      moneda={moneda}
      isPending={timbrar.isPending}
      onClose={() => setConfirmOpen(false)}
      onConfirm={confirmarTimbrado}
    />
  ) : null;

  const externo = useContext(ContextoExterno);
  if (externo) {
    const verificado = externo.documentos.some(d => d.pago === pagoId);
    return <span className="text-body text-muted-foreground">{verificado ? "REP externo verificado" : "REP por verificar"}</span>;
  }
  if (estadoRep === "NoAplica") {
    return <span className="text-body text-muted-foreground">REP no aplica</span>;
  }

  if (requiereRecuperar) {
    return <PagoRepRecuperacion key={pagoId} pagoId={pagoId} facturaId={facturaId}
      claimAt={facturapiRepClaimAt} editable={puedeMutar} onLiberado={confirmarLiberacion} />;
  }

  if (enTramite && !repCancelado) {
    return (
      <PagoRepEnTramite
        puedeMutar={puedeMutar}
        isPending={consultar.isPending}
        onConsultar={() => consultar.mutate(pagoId)}
      />
    );
  }
  if (repTimbrado) {
    const label = `${serieRep ?? ""}${folioRep}`;
    return (
      <div role="group" aria-label={`Documentos del REP ${label}`} className="flex min-w-0 flex-wrap items-center gap-1 sm:gap-2">
        <span className="text-body-sm">REP emitido</span>
        <CfdiEstadoBadge tono="timbrada" mono className="max-w-full shrink-0 whitespace-nowrap">
          {label}
        </CfdiEstadoBadge>
        <span className="w-full whitespace-normal text-label text-muted-foreground">Registro local · vigencia SAT por verificar</span>
        <div className="flex flex-wrap items-center gap-0.5 sm:gap-2">
          <Hint label="Previsualizar PDF del REP">
            <Button
              variant="outline" size="icon" className="size-11 md:h-8 md:w-8"
              aria-label="Previsualizar PDF del REP"
              onClick={(e) => { e.stopPropagation(); onPreview(pagoId, label, uuidRep); }}
            >
              <Eye className="size-4" />
            </Button>
          </Hint>
          <FacturaDownloadButton stored={null} kind="pdf" pagoId={pagoId} uuidRep={uuidRep} size="icon" className="size-11 md:h-8 md:w-8" />
          <FacturaDownloadButton stored={null} kind="xml" pagoId={pagoId} uuidRep={uuidRep} size="icon" className="size-11 md:h-8 md:w-8" />
        </div>
      </div>
    );
  }
  if (repCancelado || repError) {
    return (
      <PagoRepReintentoBadge
        repCancelado={repCancelado}
        puedeMutar={puedeMutar}
        isPending={timbrar.isPending}
        onSolicitar={solicitarTimbrado}
        confirmDialog={confirmDialog}
      />
    );
  }
  return <CfdiEstadoBadge tono="borrador">REP pendiente</CfdiEstadoBadge>;
}
