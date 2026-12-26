import { Repeat2, RefreshCw, Copy } from "lucide-react";
import { Navigate } from "react-router";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { KpiCard } from "@/components/shared/KpiCard";
import { KpiStrip } from "@/components/shared/KpiStrip";
import PaginationControls from "@/components/shared/PaginationControls";
import { usePermissions, useDocumentTitle } from "@/hooks/shared";
import { useIdempotenciaLog, type FnFilter } from "@/features/admin/hooks";
import type { IdempotenciaRow } from "@/features/admin/services";

import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
const FN_LABEL: Record<string, string> = {
  crear_embarque_completo: "Crear embarque",
  duplicar_embarque_completo: "Duplicar embarque",
  consolidar_proformas: "Consolidar proformas",
  marcar_proforma_facturada: "Marcar facturada",
  actualizar_embarque_completo: "Editar embarque",
  avanzar_estado_embarque: "Avanzar estado",
  actualizar_cotizacion_costos: "Editar costos cotización",
  upload_documento_embarque: "Subir documento",
};

const FN_OPTIONS: { value: FnFilter; label: string }[] = [
  { value: "todos", label: "Todas las operaciones" },
  { value: "crear_embarque_completo", label: FN_LABEL.crear_embarque_completo },
  { value: "duplicar_embarque_completo", label: FN_LABEL.duplicar_embarque_completo },
  { value: "actualizar_embarque_completo", label: FN_LABEL.actualizar_embarque_completo },
  { value: "avanzar_estado_embarque", label: FN_LABEL.avanzar_estado_embarque },
  { value: "actualizar_cotizacion_costos", label: FN_LABEL.actualizar_cotizacion_costos },
  { value: "upload_documento_embarque", label: FN_LABEL.upload_documento_embarque },
  { value: "consolidar_proformas", label: FN_LABEL.consolidar_proformas },
  { value: "marcar_proforma_facturada", label: FN_LABEL.marcar_proforma_facturada },
];

// EC-07: `formatFechaSegura` valida la fecha antes de formatear (el adaptador
// previo llamaba `d.toISOString()`, que lanza RangeError con Invalid Date).
import { formatFechaSegura } from "@/lib/formatters";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { Hint } from "@/components/shared/Hint";

export default function Idempotencia() {
  useDocumentTitle('Idempotencia');
  const { isAdmin } = usePermissions();
  const { filtroFn, setFiltroFn, page, setPage, hasNextPage, rows, isLoading, isFetching, isError, refetch, totales } =
    useIdempotenciaLog(isAdmin);

  if (!isAdmin) return <Navigate to="/" replace />;

  const copyKey = async (k: string) => {
    try {
      await navigator.clipboard.writeText(k);
      notifySuccess(undefined, { title: "requestId copiado" });
    } catch (error) {
      notifyError(undefined, { title: "No se pudo copiar", error,
        method: "COPY_IDEMPOTENCY_REQUEST_ID", context: { idempotencyKey: k } });
    }
  };

  const badgeResultado = (r: IdempotenciaRow) => r.pending
    ? <Badge variant="outline">Pendiente</Badge>
    : r.hits === 0
      ? <Badge variant="success">Creado</Badge>
      : <Badge variant="warning">Respuesta cacheada</Badge>;

  const columns: ColumnDef<IdempotenciaRow, unknown>[] = defineColumns<IdempotenciaRow>([
    {
      id: "created_at",
      header: "Fecha",
      cell: ({ row }) => <span className="text-body tabular-nums">{formatFechaSegura(row.original.created_at, "dd/MM/yyyy HH:mm:ss")}</span>,
    },
    {
      id: "fn",
      header: "Operación",
      cell: ({ row }) => <span className="text-body">{FN_LABEL[row.original.fn] ?? row.original.fn}</span>,
    },
    {
      id: "key",
      header: "requestId",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <div className="flex items-center gap-1">
            <code className="text-body-sm font-mono text-muted-foreground">{r.key.slice(0, 8)}…{r.key.slice(-4)}</code>
            <Hint label="Copiar requestId completo">
              <Button size="icon" variant="ghost" className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0" onClick={() => copyKey(r.key)} aria-label="Copiar requestId completo">
                <Copy className="h-3 w-3" />
              </Button>
            </Hint>
          </div>
        );
      },
    },
    {
      id: "user_email",
      header: "Usuario",
      cell: ({ row }) => <span className="text-body text-muted-foreground">{row.original.user_email ?? (row.original.user_id ? row.original.user_id.slice(0, 8) : "—")}</span>,
    },
    {
      id: "hits",
      header: "Reintentos",
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className={`text-body tabular-nums ${row.original.hits > 0 ? "font-semibold text-warning" : "text-muted-foreground"}`}>
          {row.original.hits}
        </span>
      ),
    },
    { id: "result", header: "Resultado", cell: ({ row }) => badgeResultado(row.original) },
  ]);

  return (
    <PageContainer>
      <PageHeader
        icon={<Repeat2 className="h-6 w-6 text-accent" />}
        title="Idempotencia"
        description="Auditoría de mutaciones críticas: requestId, operación y resultado (creado vs respuesta cacheada)."
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Recargar
          </Button>
        }
      />

      <KpiStrip desktopCols={3} mobileStack>
        <KpiCard label="Registros creados" value={totales.totalCreados} />
        <KpiCard label="Respuestas cacheadas" value={totales.totalCacheados} />
        <KpiCard label="Duplicados bloqueados" value={totales.totalDuplicadosBloqueados} />
      </KpiStrip>

      <div className="flex items-center gap-3 flex-wrap">
        <Select value={filtroFn} onValueChange={(v) => setFiltroFn(v as FnFilter)}>
          <SelectTrigger aria-label="Filtrar por función" className="w-full sm:w-[260px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {FN_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="text-body-sm text-muted-foreground ml-auto">
          {rows.length} {rows.length === 1 ? "registro" : "registros"}
        </span>
      </div>

      <Card>
        <CardContent className="p-0">
          {isError ? (
            <ErrorState className="m-4" onRetry={() => void refetch()} />
          ) : (
          <ResponsiveDataTable
            columns={columns}
            data={rows}
            isLoading={isLoading}
            rowKey={(r) => r.key}
            emptyMessage="Sin claves de idempotencia recientes"
            density={TABLE_DENSITY.listado}
            mobileCard={(r) => (
              <div className="space-y-1.5 text-body-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{FN_LABEL[r.fn] ?? r.fn}</span>
                  {badgeResultado(r)}
                </div>
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span className="tabular-nums">{formatFechaSegura(r.created_at, "dd/MM/yyyy HH:mm:ss")}</span>
                  <span className="tabular-nums">Reintentos: {r.hits}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-label text-muted-foreground">{r.key.slice(0, 8)}…{r.key.slice(-4)}</code>
                  <Button size="icon" variant="ghost" className="min-h-11 min-w-11" onClick={() => copyKey(r.key)} aria-label="Copiar requestId completo">
                    <Copy className="size-3.5" />
                  </Button>
                </div>
                <p className="text-label text-muted-foreground truncate">{r.user_email ?? (r.user_id ? r.user_id.slice(0, 8) : "—")}</p>
              </div>
            )}
          />
          )}
        </CardContent>
      </Card>

      {!isLoading && !isError && (
        <PaginationControls
          page={page}
          totalPages={hasNextPage ? page + 2 : page + 1}
          onPageChange={setPage}
          hideWhenSinglePage
        />
      )}
    </PageContainer>
  );
}
