import { Mail, XCircle, Stamp, Eye, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { FacturaDownloadButton } from "@/features/facturacion/components/FacturaDownloadButton";
import { AmbienteBadge } from "@/features/facturacion/components/AmbienteBadge";
import { CfdiEstadoBadge, type CfdiEstadoTono } from "@/features/facturacion/components/CfdiEstadoBadge";
import type { EstadoNotaCredito } from "@/features/facturacion/services/notasCredito";
import { admiteVinculos, cancelacionEnCurso } from "./facturaNotasCreditoConceptos";

const ESTADO_TONO: Record<EstadoNotaCredito, CfdiEstadoTono> = {
  Borrador: "borrador",
  Aprobada: "aprobada",
  Timbrada: "timbrada",
  Aplicada: "aplicada",
  Cancelada: "cancelada",
};

export interface NotaCreditoRow {
  id: string;
  folio: string;
  /** Serie fiscal devuelta por FacturAPI (source of truth post-timbre). */
  serie?: string | null;
  /** Folio fiscal numérico devuelto por FacturAPI (source of truth post-timbre). */
  folio_fiscal?: number | null;
  fecha_emision: string;
  motivo: string;
  estado: EstadoNotaCredito;
  monto: number | string;
  moneda: string;
  pdf_url: string | null;
  xml_url: string | null;
  ambiente: "sandbox" | "live" | null;
  /** v13.821.6 (P1-2): bloquea una segunda cancelación mientras el SAT verifica. */
  cancellation_status?: string | null;
}

export interface OpcionesNotaCredito {
  canEdit: boolean;
  soloLectura?: boolean;
  uuidFacturaOriginal: string | null;
  timbrando: boolean;
  onTimbrar: (id: string) => void;
  onEmail: (id: string) => void;
  onCancelar: (id: string) => void;
  onVinculos?: (id: string) => void;
}

export interface PropsNotaCredito extends OpcionesNotaCredito {
  row: NotaCreditoRow;
  onPreview: (n: NotaCreditoRow) => void;
}

// La serie y el folio fiscal sustituyen al folio interno tras el timbrado.
export function FolioNotaCredito({ row: n }: { row: NotaCreditoRow }) {
  return (
    <>
      {n.folio.startsWith("BORRADOR-") ? (
        <CfdiEstadoBadge tono="borrador">Borrador</CfdiEstadoBadge>
      ) : n.folio_fiscal != null ? `${n.serie ?? ""}${n.folio_fiscal}` : n.folio}
      <AmbienteBadge ambiente={n.ambiente} />
    </>
  );
}

export function EstadoNota({ estado }: { estado: EstadoNotaCredito }) {
  return <CfdiEstadoBadge tono={ESTADO_TONO[estado]}>{estado}</CfdiEstadoBadge>;
}

function RevisarVinculos({ row, movil, onVinculos, canEdit, soloLectura }: PropsNotaCredito & { movil?: boolean }) {
  if (!onVinculos || !canEdit || soloLectura || !admiteVinculos(row)) return null;
  return <Button type="button" variant="outline" size="sm" className={movil ? "min-h-11" : "h-7"}
    aria-label="Revisar vínculos de conceptos" onClick={() => onVinculos(row.id)}>
    <Link2 aria-hidden className="size-3.5" /> Vínculos
  </Button>;
}

export function AccionesNotaCredito(props: PropsNotaCredito & { movil?: boolean }) {
  const { row: n, canEdit, soloLectura, uuidFacturaOriginal, timbrando, onTimbrar, onEmail, onCancelar, onPreview, movil } = props;
  const timbrada = n.estado === "Timbrada" || n.estado === "Aplicada";
  const enVerificacion = cancelacionEnCurso(n.cancellation_status);
  const puedeTimbrar = n.estado === "Borrador" && !!uuidFacturaOriginal;
  const iconSize = movil ? "min-h-11 min-w-11" : "min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0";

  return (
    <div className={movil ? "flex flex-wrap items-center justify-end gap-1" : "flex justify-end items-center gap-1"}>
      {timbrada && (
        <>
          <RevisarVinculos {...props} />
          <Hint label="Previsualizar PDF">
            <Button
              variant="outline" size="icon" className={iconSize}
              aria-label="Previsualizar PDF"
              onClick={() => onPreview(n)}
            >
              <Eye className="h-3.5 w-3.5" />
            </Button>
          </Hint>
          <FacturaDownloadButton stored={n.pdf_url} kind="pdf" notaCreditoId={n.id} />
          <FacturaDownloadButton stored={n.xml_url} kind="xml" notaCreditoId={n.id} />
          {!soloLectura && <Hint label="Reenviar por email">
            <Button
              variant="outline" size="icon" className={iconSize}
              aria-label="Reenviar por email"
              onClick={() => onEmail(n.id)}
            >
              <Mail className="h-3.5 w-3.5" />
            </Button>
          </Hint>}
        </>
      )}
      {canEdit && puedeTimbrar && (
        <Button
          variant="outline" size="sm" className={movil ? undefined : "h-7"}
          onClick={() => onTimbrar(n.id)}
          disabled={timbrando}
        >
          <Stamp className="h-3.5 w-3.5 mr-1" /> Timbrar
        </Button>
      )}
      {canEdit && n.estado === "Timbrada" && (
        <Hint label={enVerificacion ? "El SAT está verificando la cancelación" : "Cancelar NC"}>
          <span className="inline-flex" tabIndex={enVerificacion ? 0 : undefined}>
            <Button
              variant="ghost" size="icon" className={iconSize}
              aria-label="Cancelar NC"
              disabled={enVerificacion}
              onClick={() => onCancelar(n.id)}
            >
              <XCircle className="h-3.5 w-3.5 text-destructive" />
            </Button>
          </span>
        </Hint>
      )}
    </div>
  );
}
