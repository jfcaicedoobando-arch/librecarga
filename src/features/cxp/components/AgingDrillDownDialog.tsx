/**
 * Diálogo drill-down de aging: al abrir una fila de proveedor en /compras/aging
 * muestra sus facturas con saldo abierto, con badge de cubeta y exporta a CSV.
 */
import { useMemo, useState } from "react";
import { FileText, X, AlertTriangle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { dialogSize } from "@/components/shared/utils/dialogTokens";
import { defineColumns } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { useFacturasCxP } from "@/features/cxp/hooks";
import type { FacturaCxP } from "@/features/cxp/services";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { CxpAgingRow } from "@/features/cxp/services/cxpAging";
import { bucketDeDias, BUCKET_LABELS, BUCKET_TONE, type CubetaAging } from "../domain/agingBuckets";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { todayLocalISO } from "@/lib/date/today";
import { AgingKpiRow, FacturaAgingCard } from "./AgingDrillDownDialog.parts";
import { AgingActionBar } from "@/components/shared/AgingActionBar";
import { CUBETAS_AGING } from "@/lib/aging/buckets";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { clasificarAFecha } from "@/lib/aging/reportScope";
import { toCsv } from "@/lib/csv/serializeCsv";
import { descargarBlob } from "@/lib/downloadBlob";
import { notifySuccess } from "@/lib/ui/appFeedback";

const opciones = [
  { value: "todas" as const, label: "Todas" },
  ...CUBETAS_AGING.map((value) => ({ value, label: value === "mas_90" ? ">90 d" : BUCKET_LABELS[value] })),
];

const COLUMNS = defineColumns<FacturaCxP>([
  { id: "folio_prov", header: "Folio prov.", cell: ({ row }) => <span className="font-mono text-body-sm">{row.original.folio_proveedor}</span> },
  { id: "emision", header: "Emisión", cell: ({ row }) => formatDate(row.original.fecha_emision) },
  { id: "vencimiento", header: "Vencimiento", cell: ({ row }) => row.original.fecha_vencimiento ? formatDate(row.original.fecha_vencimiento) : "—" },
  {
    id: "dias", header: "Días",
    cell: ({ row }) => {
      const bucket = bucketDeDias(row.original.dias_vencido);
      return (
        <div className="flex items-center gap-1.5">
          <span className="tabular-nums text-body">{row.original.dias_vencido > 0 ? `+${row.original.dias_vencido}` : row.original.dias_vencido}</span>
          <ToneBadge tone={BUCKET_TONE[bucket]}>{BUCKET_LABELS[bucket]}</ToneBadge>
        </div>
      );
    },
  },
  { id: "saldo", header: "Saldo", meta: { align: "right" }, cell: ({ row }) => <span className="tabular-nums font-medium">{formatCurrency(row.original.saldo, row.original.moneda)}</span> },
]);

function exportarCsvAging(filtradas: FacturaCxP[], proveedor: CxpAgingRow, fechaReferencia: string, cubeta: CubetaAging | "todas") {
  const headers = ["Folio proveedor", "Emisión", "Vencimiento", "Días", "Cubeta", "Moneda", "Saldo", "Fecha para antigüedad", "Filtro de cubeta"];
  const dataRows = filtradas.map((f) => {
    const bucket = bucketDeDias(f.dias_vencido);
    return [
      f.folio_proveedor ?? "", f.fecha_emision ?? "", f.fecha_vencimiento ?? "",
      String(f.dias_vencido), BUCKET_LABELS[bucket], f.moneda, String(f.saldo),
      fechaReferencia, cubeta === "todas" ? "Todas las cubetas" : BUCKET_LABELS[cubeta],
    ];
  });
  const slug = proveedor.proveedor_nombre.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30);
  const filename = `aging-${slug}-${fechaReferencia}.csv`;
  descargarBlob(new Blob([`\uFEFF${toCsv(headers, dataRows, ",", [3, 6])}`], { type: "text/csv;charset=utf-8;" }), filename);
  notifySuccess(undefined, { title: "CSV descargado", description: `${filename} · ${filtradas.length} fila(s)` });
}

interface Props {
  proveedor: CxpAgingRow | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  cubetaInicial?: CubetaAging | "todas";
  fechaReferencia?: string;
}

function AgingHeader({ proveedor, detalleDisponible, count, fechaReferencia }: {
  proveedor: CxpAgingRow | null;
  detalleDisponible: boolean;
  count: number;
  fechaReferencia: string;
}) {
  return (
    <DialogHeader className="px-6 pt-5 pb-4 border-b bg-muted/30 space-y-1">
      <div className="flex items-center gap-3 flex-wrap">
        <FileText className="size-5 text-accent" aria-hidden />
        <DialogTitle className="text-primary">Facturas con saldo</DialogTitle>
        {proveedor && detalleDisponible && (
          <Badge variant="neutral" size="sm" className="font-mono tabular-nums">
            {count} factura{count === 1 ? "" : "s"}
          </Badge>
        )}
        {proveedor && <Badge variant="outline" size="sm">{proveedor.moneda}</Badge>}
      </div>
      <DialogDescription>
        Facturas abiertas del proveedor clasificadas al {formatDate(fechaReferencia)} en la cubeta seleccionada.
      </DialogDescription>
      {proveedor && <p className="text-body-sm font-medium text-foreground">{proveedor.proveedor_nombre}</p>}
    </DialogHeader>
  );
}

function AgingTableBody({ proveedor, isError, isLoading, isFetching, refetch, filtradas }: {
  proveedor: CxpAgingRow | null;
  isError: boolean;
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => void;
  filtradas: FacturaCxP[];
}) {
  if (!proveedor) {
    return (
      <div className="flex items-center gap-2 text-body text-muted-foreground py-8 justify-center">
        <AlertTriangle className="size-4" aria-hidden /> Selecciona un proveedor.
      </div>
    );
  }
  if (isError) {
    return (
      <ErrorStateInline title="No se pudieron consultar las facturas del proveedor"
        message="Reintenta para actualizar la cubeta seleccionada." onRetry={refetch} retrying={isFetching} />
    );
  }
  return (
    <ResponsiveDataTable<FacturaCxP> columns={COLUMNS} data={filtradas} isLoading={isLoading}
      rowKey={(f) => f.id} mobileCard={(factura) => <FacturaAgingCard factura={factura} />}
      getRowHref={(f) => `/compras/facturas/${f.id}`}
      getRowAriaLabel={(f) => `Factura ${f.folio_proveedor || f.folio_interno}`}
      emptyMessage="Este proveedor no tiene facturas con saldo en esta cubeta"
      density={TABLE_DENSITY.embebida} striped hoverable />
  );
}

function AgingDrillDownBody({ proveedor, open, onOpenChange, cubetaInicial = "todas", fechaReferencia = todayLocalISO() }: Props) {
  const [cubeta, setCubeta] = useState<CubetaAging | "todas">(cubetaInicial);
  const { data: facturas = [], isLoading, isError, isFetching, refetch } = useFacturasCxP(
    proveedor ? { proveedor_id: proveedor.proveedor_id, moneda: proveedor.moneda } : {},
  );
  const moneda = proveedor?.moneda;
  const abiertas = useMemo(
    () => clasificarAFecha(facturas, fechaReferencia).filter((f) =>
      f.saldo > 0.005 && f.moneda === moneda &&
      !(f.estado === "Pagada" && f.saldo <= 0.01 && f.pagado + f.notas_credito > 0),
    ),
    [facturas, moneda, fechaReferencia],
  );
  const filtradas = useMemo(
    () => (cubeta === "todas" ? abiertas : abiertas.filter((f) => bucketDeDias(f.dias_vencido) === cubeta)),
    [abiertas, cubeta],
  );
  const subtotalVisible = useMemo(() => filtradas.reduce((acc, f) => acc + Number(f.saldo ?? 0), 0), [filtradas]);
  const detalleDisponible = !isLoading && !isError;
  const exportCount = detalleDisponible ? filtradas.length : undefined;

  return (
    <TooltipProvider delayDuration={150}>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={`${dialogSize["3xl"]} max-h-[90dvh] flex flex-col gap-0 p-0`}>
          <AgingHeader proveedor={proveedor} detalleDisponible={detalleDisponible} count={filtradas.length} fechaReferencia={fechaReferencia} />
          {proveedor && (
            <AgingActionBar options={opciones} cubeta={cubeta} onChange={setCubeta}
              onExport={() => { if (detalleDisponible && filtradas.length > 0) exportarCsvAging(filtradas, proveedor, fechaReferencia, cubeta); }}
              exportDisabled={!exportCount} exportCount={exportCount} />
          )}
          {proveedor && <AgingKpiRow proveedor={proveedor} />}
          <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-4">
            <AgingTableBody proveedor={proveedor} isError={isError} isLoading={isLoading} isFetching={isFetching}
              refetch={() => void refetch()} filtradas={filtradas} />
          </div>
          <div className="px-6 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] border-t flex flex-wrap items-center justify-between gap-2 bg-background">
            {proveedor && detalleDisponible && filtradas.length > 0 ? (
              <p className="text-body-sm text-muted-foreground tabular-nums">
                Subtotal cubeta ({proveedor.moneda}):{" "}
                <span className="font-semibold text-foreground">{formatCurrency(subtotalVisible, proveedor.moneda)}</span>
              </p>
            ) : <span />}
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              <X className="size-4 mr-1" aria-hidden /> Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}

/** Cada apertura/proveedor/moneda comienza en la cubeta solicitada, sin filtro heredado. */
export function AgingDrillDownDialog(props: Props) {
  const identity = `${props.proveedor?.proveedor_id}:${props.proveedor?.moneda}:${props.open}:${props.cubetaInicial ?? "todas"}:${props.fechaReferencia}`;
  return <AgingDrillDownBody key={identity} {...props} />;
}
