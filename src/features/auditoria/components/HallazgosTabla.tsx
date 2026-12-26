/**
 * Tabla pura de hallazgos de auditoría — render solamente.
 */
import { CheckCircle2, ExternalLink } from "lucide-react";

import { HallazgoSeveridadBadge } from "./HallazgoSeveridadBadge";
import { Hint } from "@/components/shared/Hint";
import { Button } from "@/components/ui/button";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { HallazgoMobileCard } from "./HallazgoMobileCard";
import { revisionKey } from "@/features/auditoria/hooks";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";
import {
  reglaLabel,
  reglaToTab,
} from "./hallazgosTablaConfig";
import { ExplicarHallazgoButton } from "./ExplicarHallazgoButton";
import { HallazgoDetalleCell } from "./HallazgoDetalleCell";
import { HallazgoResponsableCell } from "./HallazgoResponsableCell";
import { buildSelectColumn } from "./hallazgosTablaSelectColumn";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { formatFechaHoraCorta } from "@/lib/formatters";

interface Props {
  visibles: HallazgoAuditoria[];
  start: number;
  revisiones: Map<string, AuditoriaRevision> | undefined;
  currentUserId?: string | null;
  canWriteRevisiones?: boolean;
  onMarcarRevisado: (h: HallazgoAuditoria) => void;
  onAsignarResponsable: (h: HallazgoAuditoria) => void;
  // Selección múltiple
  selectedIds: Set<string>;
  selectablesEnPagina: string[];
  onToggleSelected: (id: string) => void;
  onToggleAllVisible: () => void;
}

export function HallazgosTabla(props: Props) {
  const {
    visibles, start, revisiones, currentUserId,
    canWriteRevisiones = true,
    onMarcarRevisado, onAsignarResponsable,
    selectedIds, selectablesEnPagina, onToggleSelected, onToggleAllVisible,
  } = props;
  const abrirEmbarque = (h: HallazgoAuditoria) => {
    window.open(
      `${window.location.origin}/embarques/${h.embarque_id}?tab=${reglaToTab[h.regla]}`,
      "_blank", "noopener,noreferrer",
    );
  };
  const getRevision = (h: HallazgoAuditoria) => revisiones?.get(revisionKey(h)) ?? null;

  const cols: ColumnDef<HallazgoAuditoria, unknown>[] = defineColumns<HallazgoAuditoria>([
    ...(canWriteRevisiones
      ? [buildSelectColumn({ revisiones, selectedIds, selectablesEnPagina, onToggleSelected, onToggleAllVisible })]
      : []),
    { id: "sev", header: "Severidad", meta: { width: COL_W.fecha },
      cell: ({ row }) => <HallazgoSeveridadBadge severidad={row.original.severidad} /> },
    { id: "exp", header: "Expediente", meta: { width: COL_W.monto, className: "font-mono font-medium tabular-nums text-body-sm" },
      cell: ({ row }) => {
        const h = row.original;
        return (
          <Hint label={`Abrir embarque ${h.expediente}`}>
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 font-normal"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); abrirEmbarque(h); }}
            >
              {h.expediente}
            </Button>
          </Hint>
        );
      } },
    { id: "regla", header: "Regla", meta: { width: COL_W.nombre, className: "text-body-sm text-muted-foreground" }, cell: ({ row }) => reglaLabel[row.original.regla] },
    { id: "detalle", header: "Detalle", meta: { className: "text-body-sm" },
      cell: ({ row }) => {
        return <HallazgoDetalleCell hallazgo={row.original} />;
      } },
    { id: "resp", header: "Responsable", meta: { width: COL_W.ruta, className: "text-body-sm" },
      cell: ({ row }) => (
        <HallazgoResponsableCell
          hallazgo={row.original}
          revision={getRevision(row.original) ?? undefined}
          currentUserId={currentUserId}
          canEdit={canWriteRevisiones}
          onAsignarResponsable={onAsignarResponsable}
        />
      ) },
    { id: "rev", header: "Revisión", meta: { width: COL_W.monto },
      cell: ({ row }) => {
        const h = row.original;
        const revision = getRevision(h);
        if (!canWriteRevisiones) {
          if (revision?.estado_revision === "revisado") {
            return (
              <span className="inline-flex items-center gap-1 text-label text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> Revisado
              </span>
            );
          }
          if (revision?.estado_revision === "en_progreso") {
            return <span className="text-label text-warning">En progreso</span>;
          }
          return <span className="text-label text-muted-foreground">Pendiente</span>;
        }
        if (revision?.estado_revision === "revisado") {
          return (
            <Hint label={`Por: ${revision.revisado_por_email ?? "—"}\n${formatFechaHoraCorta(revision.updated_at)}\nAcción: ${revision.accion_tomada ?? ""}`}>
              <Button size="sm" variant="ghost"
                className="min-h-11 md:h-7 md:min-h-0 text-label gap-1 text-success hover:text-success dark:text-success"
                onClick={(e) => { e.stopPropagation(); onMarcarRevisado(h); }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Revisado
              </Button>
            </Hint>
          );
        }
        if (revision?.estado_revision === "en_progreso") {
          return (
            <Button size="sm" variant="outline"
              className="min-h-11 md:h-7 md:min-h-0 text-label border-warning/40 text-warning"
              onClick={(e) => { e.stopPropagation(); onMarcarRevisado(h); }}
            >
              En progreso
            </Button>
          );
        }
        return (
          <Button size="sm" variant="outline" className="min-h-11 md:h-7 md:min-h-0 text-label"
            onClick={(e) => { e.stopPropagation(); onMarcarRevisado(h); }}
          >
            Marcar revisado
          </Button>
        );
      } },
    { id: "open", header: "", meta: { width: COL_W.short },
      cell: ({ row }) => {
        const h = row.original;
        return (
          <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
            <ExplicarHallazgoButton hallazgo={h} />
            <Hint label={`Abrir embarque ${h.expediente}`}>
              <Button size="icon" variant="ghost" className="min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); abrirEmbarque(h); }}
                aria-label={`Abrir embarque ${h.expediente}`}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </Button>
            </Hint>
          </div>
        );
      } },
  ]);

  return (
    <div className="rounded-md border overflow-hidden">
      <ResponsiveDataTable
        columns={cols}
        data={visibles}
        rowKey={(h) => `${h.embarque_id}-${h.regla}-${start + visibles.indexOf(h)}`}
        density={TABLE_DENSITY.listado}
        rowClassName={(h) => getRevision(h)?.estado_revision === "revisado" ? "opacity-70" : ""}
        emptyMessage="Sin hallazgos que coincidan con los filtros."
        mobileCard={(h) => {
          const id = `${h.embarque_id}::${h.regla}`;
          return (
            <HallazgoMobileCard
              hallazgo={h}
              id={id}
              revision={getRevision(h)}
              canWriteRevisiones={canWriteRevisiones}
              selected={selectedIds.has(id)}
              onToggleSelected={onToggleSelected}
              onMarcarRevisado={onMarcarRevisado}
              onAbrirEmbarque={abrirEmbarque}
            />
          );
        }}
      />
    </div>
  );
}
