import { CheckCircle2, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Hint } from "@/components/shared/Hint";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";
import { HallazgoSeveridadBadge } from "./HallazgoSeveridadBadge";
import { HallazgoDetalleCell } from "./HallazgoDetalleCell";
import { ExplicarHallazgoButton } from "./ExplicarHallazgoButton";
import { reglaLabel } from "./hallazgosTablaConfig";

interface Props {
  hallazgo: HallazgoAuditoria;
  revision: AuditoriaRevision | null;
  canWriteRevisiones: boolean;
  selected: boolean;
  onToggleSelected: (id: string) => void;
  onMarcarRevisado: (h: HallazgoAuditoria) => void;
  onAbrirEmbarque: (h: HallazgoAuditoria) => void;
  id: string;
}

export function HallazgoMobileCard({
  hallazgo: h, revision, canWriteRevisiones, selected, onToggleSelected,
  onMarcarRevisado, onAbrirEmbarque, id,
}: Props) {
  return (
    <div className="space-y-2.5 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {canWriteRevisiones && (
            <Checkbox
              checked={selected}
              onCheckedChange={() => onToggleSelected(id)}
              aria-label={`Seleccionar hallazgo ${h.expediente}`}
            />
          )}
          <div className="min-w-0">
            <Hint label={`Abrir embarque ${h.expediente}`}>
              <button
                type="button"
                className="rounded-sm text-body-sm font-mono font-semibold text-primary hover:underline tabular-nums focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={(e) => { e.stopPropagation(); onAbrirEmbarque(h); }}
              >
                {h.expediente}
              </button>
            </Hint>
            <p className="text-label text-muted-foreground truncate">{reglaLabel[h.regla]}</p>
          </div>
        </div>
        <HallazgoSeveridadBadge severidad={h.severidad} />
      </div>

      <div className="text-body-sm">
        <HallazgoDetalleCell hallazgo={h} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
        {revision?.estado_revision === "revisado" ? (
          <Badge variant="success" size="sm" className="gap-1">
            <CheckCircle2 className="h-3 w-3" aria-hidden /> Revisado
          </Badge>
        ) : revision?.estado_revision === "en_progreso" ? (
          <Badge variant="warning" size="sm">En progreso</Badge>
        ) : (
          <Badge variant="neutral" size="sm">Pendiente</Badge>
        )}
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <ExplicarHallazgoButton hallazgo={h} />
          {canWriteRevisiones && (
            <Button size="sm" variant="outline" onClick={() => onMarcarRevisado(h)}>
              {revision?.estado_revision === "revisado" ? "Ver revisión" : "Revisar"}
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="min-h-11 min-w-11 md:h-9 md:w-9 md:min-h-0 md:min-w-0"
            onClick={() => onAbrirEmbarque(h)}
            aria-label={`Abrir embarque ${h.expediente}`}
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
