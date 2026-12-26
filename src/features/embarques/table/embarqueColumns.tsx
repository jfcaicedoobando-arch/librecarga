import { AlertTriangle } from "lucide-react";
import {
  Tooltip, TooltipContent, TooltipTrigger, TooltipProvider,
} from "@/components/ui/tooltip";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import {
  statusColumn, clientColumn, dateColumn,
} from "@/components/shared/dataTable/columnBuilders";
import { calcularEstadoEmbarque } from "../domain/embarque";
import type { EmbarqueListadoRow as EmbarqueRow } from "../types/embarque";
import { getOrigen, getDestino, shortName, PLACEHOLDER_VACIO } from "@/lib/formatters";
import { ModoIcon } from "@/components/shared/ModoIcon";
import { sortByNumber } from "@/components/shared/dataTable/sortingFns";
import { expedienteConsecutivo } from "@/features/embarques/domain/embarquesPageHelpers";
import { ContenedorCell, type ContenedorInfo } from "@/features/embarques/components/ContenedorCell";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { Hint } from "@/components/shared/Hint";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { EtiquetaMargenBajo } from '../components/EtiquetaMargenBajo';
import type { EtiquetaMargen } from '../services/etiquetasMargen';

export type { ContenedorInfo };
export interface DocsInfo { pendientes: number; total: number }

export interface BuildColumnsParams {
  etiquetasMargen?: Record<string, EtiquetaMargen>;
  docsMap: Record<string, DocsInfo>;
  /**
   * @deprecated MR-UI-03: contaba embarques por expediente, no contenedores.
   * Se conserva sólo por compatibilidad de firma; ya no se usa.
   */
  contenedoresPorExpediente?: Record<string, number>;
  /**
   * Map por embarque_id con info real de `embarque_contenedores`
   * (Fase 3 v12.12.0). Cuando existe, tiene prioridad sobre el legacy.
   * `incompletos` (v12.14.1): contenedores hijos sin número o tipo capturado.
   */
  contenedoresInfoMap?: Record<string, ContenedorInfo>;
}

/**
 * Columnas nativas TanStack (`ColumnDef<EmbarqueRow>`) usadas por
 * `Embarques.tsx` con `sortMode="server"`: `enableSorting` actúa sólo como
 * flag visual (cursor + icono); el orden real lo resuelve el RPC
 * `embarques_listado` vía `controlledSort`/`onSortChange`.
 *
 * Columnas de estado, cliente, etd y eta usan los builders de Oleada 1.
 * Las columnas de dominio específico (BL Master, contenedor, modo,
 * origen/destino) permanecen como columnas nativas.
 */
export function buildEmbarqueColumns({
  docsMap, contenedoresInfoMap = {}, etiquetasMargen = {},
}: BuildColumnsParams): ColumnDef<EmbarqueRow, unknown>[] {
  return defineColumns<EmbarqueRow>([
    {
      id: "expediente",
      header: "Expediente",
      accessorFn: (e) => e.expediente,
      enableSorting: true,
      sortFn: sortByNumber<EmbarqueRow>((e) => expedienteConsecutivo(e.expediente)),
      meta: { width: COL_W.monto, className: "font-medium whitespace-nowrap", sticky: true },
      cell: ({ row }) => {
        const e = row.original;
        const docInfo = docsMap[e.id];
        const hayPendientes = docInfo && docInfo.pendientes > 0;
        const origen = shortName(getOrigen(e));
        const destino = shortName(getDestino(e));
        const ruta = origen || destino ? `${origen || "Origen por definir"} → ${destino || "Destino por definir"}` : "Ruta por definir";
        // MEJ-CE-251-01: en Desktop HD las columnas secundarias (BL, modo,
        // ruta, ETD, contenedores) se muestran desde 2xl; el tooltip del
        // expediente conserva el acceso a esos datos (patrón de Cotizaciones).
        const detalle = [
          `BL Master: ${e.bl_master || "—"}`,
          `Modo: ${e.modo || "—"}`,
          `Ruta: ${getOrigen(e) || "-"} → ${getDestino(e) || "-"}`,
          `ETD: ${e.etd || "—"}`,
        ].join(" · ");
        return (
          <span className="flex flex-col min-w-0 gap-0.5">
            <span className="flex items-center gap-1">
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* R257-04: `tabIndex`/`aria-label` para que el detalle de la
                      ruta también sea alcanzable por teclado y lector. */}
                  <span tabIndex={0} aria-label={detalle} className="block truncate rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                    {labelExpediente(e.expediente, e.id, e.estado)}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="right" className="text-body-sm max-w-[320px] break-words">
                  {detalle}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {hayPendientes && (
              <TooltipProvider delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span tabIndex={0} role="img" aria-label={`${docInfo.pendientes} ${docInfo.pendientes === 1 ? "documento pendiente" : "documentos pendientes"}`} className="inline-flex shrink-0 rounded focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                      <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p className="text-body-sm">{docInfo.pendientes} {docInfo.pendientes === 1 ? "doc pendiente" : "docs pendientes"}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            </span>
            <Hint label={ruta}>
              <span className="block max-w-[170px] xl:max-w-[200px] truncate text-label font-normal text-muted-foreground">{ruta}</span>
            </Hint>
            <EtiquetaMargenBajo data={etiquetasMargen[e.id]} />
          </span>
        );
      },
    },
    clientColumn<EmbarqueRow>({
      accessor: (e) => e.cliente_nombre,
      ...(({ meta: { width: COL_W.texto, className: "max-w-[180px] xl:max-w-[220px] truncate" } }) as object),
    }),
    statusColumn<EmbarqueRow>({
      domain: "embarque",
      accessor: (e) => calcularEstadoEmbarque(e.modo, e.tipo, e.etd, e.eta, e.estado, e.fecha_llegada_real),
    }),
    dateColumn<EmbarqueRow>({ id: "eta", header: "ETA", accessor: (e) => e.eta ?? null }),
    {
      id: "bl",
      header: "BL Master",
      // Oculto en tableta (<xl) — el detalle del embarque muestra el BL.
      meta: { width: COL_W.folio, className: "text-body-sm hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      // VB-30: placeholder vacío unificado (em dash), como el detalle.
      cell: ({ row }) => row.original.bl_master || PLACEHOLDER_VACIO,
    },
    {
      id: "contenedor",
      header: "Contenedores",
      meta: { width: "min-w-[160px] max-w-[200px]", className: "text-body-sm font-mono" },
      cell: ({ row }) => (
        <ContenedorCell
          embarque={row.original}
          info={contenedoresInfoMap[row.original.id]}
        />
      ),
    },
    {
      id: "modo",
      header: "Modo",
      // En tableta (<xl) se oculta para dejar más ancho a Cliente/Estado.
      meta: { width: COL_W.short, className: "hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => (
        <span className="flex items-center gap-1.5">
          <ModoIcon modo={row.original.modo} size={14} />
          <span className="text-body-sm">{row.original.modo}</span>
        </span>
      ),
    },
    {
      id: "origen",
      header: "Origen",
      meta: { width: COL_W.monto, className: "text-body-sm truncate hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => {
        const v = shortName(getOrigen(row.original));
        return <Hint label={v}><span className="block truncate">{v}</span></Hint>;
      },
    },
    {
      id: "destino",
      header: "Destino",
      meta: { width: COL_W.monto, className: "text-body-sm truncate hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => {
        const v = shortName(getDestino(row.original));
        return <Hint label={v}><span className="block truncate">{v}</span></Hint>;
      },
    },
    // — Builder: dateColumn ETD (oculto en <xl, mantenemos ETA como referencia principal) —
    {
      ...dateColumn<EmbarqueRow>({ id: "etd", header: "ETD", accessor: (e) => e.etd ?? null }),
      meta: { width: COL_W.fecha, className: "hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
    },
  ]);
}
