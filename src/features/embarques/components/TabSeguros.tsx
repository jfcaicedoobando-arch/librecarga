/**
 * Bloque R — Tab Seguros: pólizas de carga del embarque.
 * La prima se incluye automáticamente como costo real en el P&L.
 */
import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { KpiCard } from "@/components/shared/KpiCard";
import { KpiStrip } from "@/components/shared/KpiStrip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import EmptyState from "@/components/empty/EmptyState";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Shield, ExternalLink, Pencil, Trash2, AlertTriangle } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { useDeleteSeguro, useSegurosEmbarque } from "@/features/embarques/hooks/useSegurosEmbarque";
import type { SeguroEmbarque } from "@/features/embarques/services/seguros";
import { DialogSeguroForm } from "./DialogSeguroForm";
import { NuevaPolizaAction } from "./NuevaPolizaAction";
import { SeguroMobileCard, VigenciaSeguroBadge } from "./seguros/SeguroMobileCard";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { contarVigenciasSeguros } from "@/features/embarques/domain/vigenciaSeguros";

interface Props {
  embarqueId: string;
  canEdit: boolean;
  tipoCambioUsd?: number | null;
  tipoCambioEur?: number | null;
}

export function TabSeguros({ embarqueId, canEdit, tipoCambioUsd = null, tipoCambioEur = null }: Props) {
  const { data, isLoading, isError, isFetching, refetch } = useSegurosEmbarque(embarqueId);
  const seguros = useMemo(() => (isError ? [] : data ?? []), [isError, data]);
  const del = useDeleteSeguro(embarqueId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SeguroEmbarque | null>(null);
  const [deleting, setDeleting] = useState<SeguroEmbarque | null>(null);

  const totales = useMemo(() => {
    return seguros.reduce<Record<string, number>>((acc, s) => {
      acc[s.moneda] = (acc[s.moneda] ?? 0) + Number(s.prima || 0);
      return acc;
    }, {});
  }, [seguros]);

  const columns = useMemo<ColumnDef<SeguroEmbarque, unknown>[]>(() => defineColumns<SeguroEmbarque>([
    { id: "aseguradora", header: "Aseguradora",
      cell: ({ row }) => <span className="font-medium">{row.original.aseguradora}</span> },
    { id: "numero_poliza", header: "Póliza", cell: ({ row }) => row.original.numero_poliza },
    {
      id: "vigencia", header: "Vigencia",
      cell: ({ row }) => (
        <div className="flex flex-col gap-1">
          <span className="text-body-sm">{formatDate(row.original.vigencia_desde)} → {formatDate(row.original.vigencia_hasta)}</span>
          <VigenciaSeguroBadge desde={row.original.vigencia_desde} hasta={row.original.vigencia_hasta} />
        </div>
      ),
    },
    { id: "suma_asegurada", header: "Suma asegurada", meta: { align: "right", className: "tabular-nums" },
      cell: ({ row }) => formatCurrency(Number(row.original.suma_asegurada), row.original.moneda) },
    { id: "deducible", header: "Deducible", meta: { align: "right", className: "tabular-nums" },
      cell: ({ row }) => formatCurrency(Number(row.original.deducible), row.original.moneda) },
    { id: "prima", header: "Prima (costo)", meta: { align: "right", className: "tabular-nums font-semibold" },
      cell: ({ row }) => formatCurrency(Number(row.original.prima), row.original.moneda) },
    {
      id: "certificado", header: "Certificado",
      cell: ({ row }) => row.original.certificado_url ? (
        <Button variant="link" size="sm" asChild className="h-auto p-0" onClick={(e) => e.stopPropagation()}>
          <a href={row.original.certificado_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">
            <ExternalLink className="h-3 w-3" /> Ver
          </a>
        </Button>
      ) : <span className="text-muted-foreground">—</span>,
    },
    {
      id: "acciones", header: "",
      cell: ({ row }) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Hint label="Editar"><span className="inline-flex"><Button variant="ghost" size="icon" disabled={!canEdit}
            onClick={() => { setEditing(row.original); setOpen(true); }} aria-label="Editar">
            <Pencil className="h-4 w-4" />
          </Button></span></Hint>
          <Hint label="Eliminar"><span className="inline-flex"><Button variant="ghost" size="icon" disabled={!canEdit || del.isPending}
            onClick={() => setDeleting(row.original)} aria-label="Eliminar">
            <Trash2 className="h-4 w-4" />
          </Button></span></Hint>
        </div>
      ),
    },
  ]), [canEdit, del]);

  const { vencidas, porVencer } = contarVigenciasSeguros(seguros);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading
          as="h3"
          icon={<Shield className="h-5 w-5" />}
          actions={(vencidas > 0 || porVencer > 0) && (
            <div className="flex gap-2">
              {vencidas > 0 && <Badge variant="destructive" className="gap-1">
                <AlertTriangle className="h-3 w-3" /> {vencidas} {vencidas === 1 ? "póliza vencida" : "pólizas vencidas"}
              </Badge>}
              {porVencer > 0 && <Badge className="bg-warning/10 text-warning gap-1">
                <AlertTriangle className="h-3 w-3" /> {porVencer} por vencer en 7 días
              </Badge>}
            </div>
          )}
        >
          Seguros de carga
        </SectionHeading>
        <NuevaPolizaAction canEdit={canEdit} isLoading={isLoading} isError={isError}
          onClick={() => { setEditing(null); setOpen(true); }} />
      </div>

      {Object.keys(totales).length > 0 && (
        <KpiStrip desktopCols={Math.min(Math.max(Object.keys(totales).length, 2), 4) as 2 | 3 | 4}>
          {Object.entries(totales).map(([moneda, total]) => (
            <KpiCard
              key={moneda}
              label={`Prima total (${moneda})`}
              value={formatCurrency(total, moneda)}
              sublabel="Suma de pólizas"
            />
          ))}
        </KpiStrip>
      )}

      <Card>
        <CardContent className="p-0">
          {isError ? (
            <ErrorStateInline
              title="No se pudieron consultar las pólizas"
              message="Reintenta para verificar los seguros registrados para este embarque."
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : (
            <ResponsiveDataTable
              data={seguros}
              isLoading={isLoading}
              columns={columns}
              rowKey={(r) => r.id}
              density={TABLE_DENSITY.embebida}
              mobileCard={(seguro) => (
                <SeguroMobileCard
                  seguro={seguro} canEdit={canEdit} isDeleting={del.isPending}
                  onEdit={(s) => { setEditing(s); setOpen(true); }} onDelete={setDeleting}
                />
              )}
              emptyState={(
                <div className="p-6">
                  <EmptyState
                    icon={Shield}
                    title="Sin pólizas registradas"
                    description={canEdit
                      ? "Registra la póliza de seguro de carga del embarque para que la prima entre en el P&L."
                      : "Este embarque aún no tiene pólizas de seguro de carga."}
                  />
                </div>
              )}
            />
          )}
        </CardContent>
      </Card>

      <DialogSeguroForm
        open={open} onOpenChange={setOpen} embarqueId={embarqueId}
        seguro={editing} tipoCambioUsd={tipoCambioUsd} tipoCambioEur={tipoCambioEur}
      />

      <ConfirmActionDialog
        open={!!deleting}
        onOpenChange={(v) => { if (!v && !del.isPending) setDeleting(null); }}
        title={deleting ? `¿Eliminar póliza ${deleting.numero_poliza}?` : "¿Eliminar póliza?"}
        description="Se eliminará la póliza y la prima dejará de contar como costo en el P&L del embarque."
        confirmLabel="Eliminar"
        variant="destructive"
        isPending={del.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            setDeleting(null);
          } catch {
            // El hook notifica el error; mantenemos el diálogo abierto.
          }
        }}
      />
    </div>
  );
}
