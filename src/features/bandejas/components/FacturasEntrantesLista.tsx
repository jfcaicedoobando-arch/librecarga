/**
 * Lista de documentos del buzón CxP: skeletons, estado vacío y filas.
 * v13.365.0
 */
import { Inbox } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import PaginationControls from "@/components/shared/PaginationControls";
import { useLocalPagination } from "@/hooks/shared";
import { FacturaEntranteRow } from "@/features/bandejas/components/FacturaEntranteRow";
import { useCfdisYaCapturados } from "@/features/bandejas/hooks/useCfdisYaCapturados";
import type { FacturaEntranteRow as Fila } from "@/features/cxp/services";

export interface AccionesEntrante {
  onVer: (row: Fila) => void;
  onVerXml: (row: Fila) => void;
  onCapturar: (row: Fila) => void;
  onCrearFactura: (row: Fila) => void;
  onRechazar: (row: Fila) => void;
  onReactivar?: (row: Fila) => void;
  /** v13.618.0 — Corregir lo declarado al subir (importe, proveedor, conceptos). */
  onCorregir?: (row: Fila) => void;
}

interface Props extends AccionesEntrante {
  rows: Fila[];
  isLoading: boolean;
  errorHistorial?: { onRetry: () => void; retrying?: boolean };
  puedeProcesar: boolean;
  soloLectura?: boolean;
  tituloVacio: string;
  textoVacio: string;
}

export function FacturasEntrantesLista({
  rows,
  isLoading,
  errorHistorial,
  puedeProcesar,
  soloLectura = false,
  tituloVacio,
  textoVacio,
  ...acciones
}: Props) {
  // v13.368.0 — Sólo interesa en la bandeja activa: marcar CFDI ya capturados.
  const { pageRows, pagination } = useLocalPagination(rows, 25);
  const facturaDeCfdi = useCfdisYaCapturados(soloLectura ? [] : pageRows);

  if (errorHistorial) {
    return <ErrorStateInline title="No se pudo consultar el historial" message="Reintenta la consulta de esta pestaña." {...errorHistorial} />;
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-lg" />)}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
            <Inbox className="h-5 w-5 text-muted-foreground" />
          </span>
          <p className="text-body-sm font-medium">{tituloVacio}</p>
          <p className="max-w-sm text-label text-muted-foreground">{textoVacio}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        {pageRows.map((row) => {
          const existente = facturaDeCfdi(row.uuid_fiscal);
          return (
            <FacturaEntranteRow
              key={row.id}
              row={row}
              puedeProcesar={puedeProcesar}
              soloLectura={soloLectura}
              facturaExistenteId={existente?.id ?? null}
              facturaExistenteFolio={existente?.folio_interno ?? null}
              facturaExistenteCancelada={existente?.estado === "Cancelada"}
              {...acciones}
            />
          );
        })}
      </div>
      {pagination.totalPages > 1 && <PaginationControls {...pagination} />}
    </div>
  );
}
