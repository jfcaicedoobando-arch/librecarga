import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { diasRestantesSeguro } from "@/features/embarques/domain/vigenciaSeguros";
import type { SeguroEmbarque } from "@/features/embarques/services/seguros";

export function VigenciaSeguroBadge({ desde, hasta }: { desde: string; hasta: string }) {
  if (diasRestantesSeguro(desde) > 0) return <Badge variant="secondary">Inicia el {formatDate(desde)}</Badge>;
  const dias = diasRestantesSeguro(hasta);
  if (dias < 0) return <Badge variant="destructive">Vencida</Badge>;
  if (dias <= 7) return <Badge className="bg-warning/10 text-warning">Vence en {dias}d</Badge>;
  return <Badge variant="secondary">Vigente · {dias}d</Badge>;
}

interface Props {
  seguro: SeguroEmbarque;
  canEdit: boolean;
  isDeleting: boolean;
  onEdit: (seguro: SeguroEmbarque) => void;
  onDelete: (seguro: SeguroEmbarque) => void;
}

export function SeguroMobileCard({ seguro, canEdit, isDeleting, onEdit, onDelete }: Props) {
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-body">{seguro.aseguradora}</p>
          <p className="text-body-sm text-muted-foreground font-mono">Póliza: {seguro.numero_poliza}</p>
        </div>
        <VigenciaSeguroBadge desde={seguro.vigencia_desde} hasta={seguro.vigencia_hasta} />
      </div>

      <p className="text-body-sm text-muted-foreground">
        Vigencia: {formatDate(seguro.vigencia_desde)} → {formatDate(seguro.vigencia_hasta)}
      </p>

      <div className="grid grid-cols-3 gap-2 text-body-sm">
        <div>
          <p className="text-label text-muted-foreground">Suma aseg.</p>
          <p className="tabular-nums font-medium">{formatCurrency(Number(seguro.suma_asegurada), seguro.moneda)}</p>
        </div>
        <div>
          <p className="text-label text-muted-foreground">Deducible</p>
          <p className="tabular-nums">{formatCurrency(Number(seguro.deducible), seguro.moneda)}</p>
        </div>
        <div>
          <p className="text-label text-muted-foreground">Prima</p>
          <p className="tabular-nums font-semibold">{formatCurrency(Number(seguro.prima), seguro.moneda)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {seguro.certificado_url ? (
          <Button variant="link" size="sm" asChild className="h-auto p-0">
            <a href={seguro.certificado_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">
              <ExternalLink className="h-3.5 w-3.5" /> Ver certificado
            </a>
          </Button>
        ) : (
          <span className="text-label text-muted-foreground">Sin certificado</span>
        )}
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" disabled={!canEdit} onClick={() => onEdit(seguro)} aria-label="Editar">
            <Pencil className="h-4 w-4 mr-1" /> Editar
          </Button>
          <Button variant="ghost" size="sm" className="text-destructive" disabled={!canEdit || isDeleting} onClick={() => onDelete(seguro)} aria-label="Eliminar">
            <Trash2 className="h-4 w-4 mr-1" /> Eliminar
          </Button>
        </div>
      </div>
    </div>
  );
}
