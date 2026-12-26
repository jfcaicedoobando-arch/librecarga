import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FileText, X } from "lucide-react";
import EmptyState from "@/components/empty/EmptyState";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useFocusSection } from "@/features/embarques/hooks/useFocusSection";
import type { FilaReconciliacion } from "@/features/embarques/services/reconciliacionCostos";
import type { ConceptoCostoRow } from "@/features/embarques/hooks";
import { GrupoCostosProveedor } from "./GrupoCostosProveedor";
import { ResumenAjusteBar } from "./ResumenAjusteBar";
import { calcularSubtotales } from "./grupoCostosProveedorHelpers";

const FOCUS_LABEL: Record<string, string> = {
  cxp: "facturas de proveedor por pagar",
  "costo-no-liquidado": "costos pendientes de liquidación",
  "costo-sin-factura": "costos sin factura de proveedor",
};
const FOCUS_KEYS = ["cxp", "costo-no-liquidado", "costo-sin-factura"];

interface Props {
  filas: FilaReconciliacion[];
  /**
   * EMB-NEW-05: mientras la consulta no termina se muestra "Cargando costos…".
   * Sin esto la tarjeta afirmaba "Sin costos directos" antes de tener datos.
   */
  isLoading?: boolean;
  falloConsulta?: { reintentando: boolean; reintentar: () => void };
  /** Costos crudos para resolver contenedor_id, estado_liquidacion base, etc. */
  conceptosCosto: ConceptoCostoRow[];
  showContenedorCol?: boolean;
  renderContenedor?: (id: string | null | undefined) => React.ReactNode;
  irACargarCostos?: { label: string; onClick: () => void };
}

export function ConceptosCostoCard({
  filas,
  isLoading = false,
  falloConsulta,
  conceptosCosto,
  showContenedorCol,
  renderContenedor,
  irACargarCostos,
}: Props) {
  const { focus, registerRef, clearFocus } = useFocusSection();
  const costoFocus = focus && FOCUS_KEYS.includes(focus) ? focus : null;

  // Mapa id → concepto crudo, para resolver contenedor_id.
  const rawById = useMemo(() => {
    const m = new Map<string, ConceptoCostoRow>();
    for (const c of conceptosCosto) m.set(c.id, c);
    return m;
  }, [conceptosCosto]);

  const filaContenedorId = (f: FilaReconciliacion) => rawById.get(f.concepto_costo_id)?.contenedor_id ?? null;

  const filasFiltradas = useMemo(() => {
    if (!costoFocus) return filas;
    if (costoFocus === "costo-sin-factura") {
      return filas.filter(f => f.facturas.length === 0);
    }
    // cxp / costo-no-liquidado: excluir conceptos ya pagados
    return filas.filter(f => (f.estado_liquidacion ?? "").toLowerCase() !== "pagado");
  }, [filas, costoFocus]);

  // Agrupación por proveedor, ordenada alfabéticamente.
  // P1-2: `vinculado` distingue el proveedor del catálogo (con UUID) del nombre
  // libre heredado de la cotización, que el checklist de cierre y el buzón de
  // facturas siguen tratando como "sin proveedor asignado".
  const grupos = useMemo(() => {
    const map = new Map<string, FilaReconciliacion[]>();
    for (const f of filasFiltradas) {
      const key = f.proveedor_nombre || "Sin proveedor";
      const arr = map.get(key) ?? [];
      arr.push(f);
      map.set(key, arr);
    }
    return Array.from(map.entries())
      .map(([nombre, filas]) => ({
        nombre,
        filas,
        vinculado: filas.every((f) => Boolean(rawById.get(f.concepto_costo_id)?.proveedor_id ?? f.proveedor_id)),
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [filasFiltradas, rawById]);

  // Totales globales por moneda. B-057: además de cotizado/facturado
  // guardamos `cotizadoFacturable` (sólo filas con factura) para que el
  // % de "Ahorro/Sobrecosto" no se infle con costos por devengar.
  const totales = useMemo(() => {
    // P1-1: misma fuente que el grupo; excluye filas pendientes de TC del ajuste.
    return calcularSubtotales(filasFiltradas);
  }, [filasFiltradas]);

  // MNY-NEW-03: vínculos no comparables (moneda distinta sin T.C.).
  const excluidos = filasFiltradas.reduce((s, f) => s + (f.vinculos_excluidos ?? 0), 0);

  const emptyTitle = costoFocus ? "Sin coincidencias con el filtro" : "Sin costos directos del embarque";
  const emptyDescription = costoFocus
    ? "El filtro del checklist no encuentra costos pendientes; verifica si ya fueron atendidos."
    : (irACargarCostos
        ? "Haz clic en el ícono o en el botón para capturar los costos del embarque."
        : "Aún no se han registrado costos directos para este embarque.");

  return (
    <Card ref={registerRef(costoFocus ?? "")} data-focus={costoFocus ?? undefined}>
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle>Costos directos del embarque</CardTitle>
        {costoFocus && (
          <div className="flex items-center gap-2 text-body-sm">
            <Badge variant="outline" className="border-primary text-primary">
              Filtrando: {FOCUS_LABEL[costoFocus]}
            </Badge>
            <Button size="sm" variant="ghost" className="min-h-11 px-2 text-body-sm md:h-7 md:min-h-0" onClick={clearFocus}>
              <X className="mr-1 h-3 w-3" /> Limpiar
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="p-3 space-y-3">
        {falloConsulta ? (
          <ErrorStateInline
            title="No se pudieron consultar los costos directos"
            message="Reintenta la consulta para ver los costos registrados en este embarque."
            onRetry={falloConsulta.reintentar}
            retrying={falloConsulta.reintentando}
          />
        ) : isLoading ? (
          <div className="space-y-2 p-4" data-testid="costos-cargando">
            <p className="text-body-sm text-muted-foreground">Cargando costos…</p>
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-5/6" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : grupos.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={FileText}
              title={emptyTitle}
              description={emptyDescription}
              primaryAction={costoFocus ? undefined : irACargarCostos}
            />
          </div>
        ) : (
          <>
            {excluidos > 0 && (
              <p className="text-body-sm text-warning" data-testid="costos-moneda-excluida">
                {excluidos} factura(s) de proveedor no se comparan aquí: están en otra
                moneda y les falta el tipo de cambio.
              </p>
            )}
            {totales.length > 0 && <ResumenAjusteBar totales={totales} />}

            {grupos.map(g => (
              <GrupoCostosProveedor
                key={g.nombre}
                proveedorNombre={g.nombre}
                filas={g.filas}
                showContenedorCol={showContenedorCol}
                renderContenedor={renderContenedor}
                filaContenedorId={filaContenedorId}
                vinculadoACatalogo={g.vinculado}
                onVincularProveedor={irACargarCostos?.onClick}
              />
            ))}
          </>
        )}
      </CardContent>
    </Card>
  );
}
