/**
 * Columnas + badge de estado para `AgenteTarifas` — extraídas en v13.182.0
 * (Wave 2 · Power-of-10 splits).
 */
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { sortByString, sortByNumber, sortByDate } from "@/components/shared/dataTable/sortingFns";
import { MoreHorizontal } from "lucide-react";
import type { TarifaInput, TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { AgenteTarifaRow } from "@/features/portal-agente/services";
import { formatNumber } from "@/lib/formatters/numbers";
import { formatDate } from "@/lib/formatters";
import { todayLocalISO } from "@/lib/date/today";
import { resolverEstadoVigenciaTarifa } from "@/features/costeo/utils/vigenciaTarifa";
import { etiquetaCarrierTarifa, etiquetaRutaTarifa, etiquetaUnidadTarifa } from "./agenteTarifaRutaLabel";

export function EstadoBadge({ estado }: { estado: string }) {
  // Capitaliza estado ("vigente" → "Vigente") para casar con DOMAIN_STATUSES.tarifa_maritima.
  const canonical = estado.charAt(0).toUpperCase() + estado.slice(1);
  return <StatusBadge domain="tarifa_maritima" status={canonical} />;
}

/** Badge + aviso de vigencia vencida para filas de `AgenteTarifas`. */
export function EstadoConVigencia({ t }: { t: AgenteTarifaRow }) {
  const { advertencia, programada, estadoCanonico } = resolverEstadoVigenciaTarifa({
    estadoAprobacion: t.estado_aprobacion,
    estado: t.estado,
    vigenteHasta: t.vigente_hasta,
    vigenteDesde: t.vigente_desde,
    hoy: todayLocalISO(),
  });
  const etiqueta = estadoCanonico === "Pendiente" ? "Borrador" : estadoCanonico;
  if (!advertencia) return <EstadoBadge estado={etiqueta} />;
  return (
    <div className="flex flex-col gap-0.5">
      {programada ? <Badge variant="neutral" className="w-fit">Programada</Badge> : <EstadoBadge estado={etiqueta} />}
      <span className="text-xs text-warning">{advertencia}</span>
    </div>
  );
}

export function toInitial(t: AgenteTarifaRow, recargos: TarifaRecargoInput[] = []): Partial<TarifaInput> {
  return {
    agente_id: "",
    naviera_id: t.naviera_id,
    ruta_id: t.ruta_id,
    tipo_contenedor_id: t.tipo_contenedor_id,
    flete_base: Number(t.flete_base),
    vigente_desde: t.vigente_desde,
    vigente_hasta: t.vigente_hasta,
    // B-086: la "nueva versión" debe ser fiel — antes se reseteaban los días
    // libres a 7 y se perdían TT, notas y TODOS los recargos (BAF/LSS/ISPS).
    dias_libres_demoras: t.dias_libres_demoras,
    transit_time_dias: t.transit_time_dias ?? null,
    notas: t.notas,
    recargos,
  };
}

export interface AgenteTarifasColumnsDeps {
  onEditar: (t: AgenteTarifaRow) => void;
  onDuplicar: (t: AgenteTarifaRow) => void;
  tarifaEnCarga?: string | null;
}

export function buildAgenteTarifasColumns(deps: AgenteTarifasColumnsDeps): ColumnDef<AgenteTarifaRow, unknown>[] {
  const { onEditar, onDuplicar, tarifaEnCarga } = deps;
  return defineColumns<AgenteTarifaRow>([
    {
      id: "ruta",
      header: "Ruta",
      accessorFn: (t) => etiquetaRutaTarifa(t),
      sortFn: sortByString((t) => etiquetaRutaTarifa(t)),
      enableSorting: true,
      meta: { className: "text-sm max-w-[220px] xl:max-w-[260px]" },
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="break-words">{etiquetaRutaTarifa(row.original)}</div>
          <span className="block text-xs text-muted-foreground 2xl:hidden">{etiquetaCarrierTarifa(row.original)}</span>
          {row.original.estado_aprobacion === "rechazada" && row.original.motivo_rechazo && (
            <p className="text-xs text-destructive mt-1">
              <strong>Motivo:</strong> {row.original.motivo_rechazo}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "estado",
      header: "Estado",
      accessorFn: (t) => t.estado_aprobacion,
      enableSorting: true,
      cell: ({ row }) => <EstadoConVigencia t={row.original} />,
    },
    {
      id: "naviera",
      header: "Naviera / Carrier",
      accessorFn: (t) => etiquetaCarrierTarifa(t),
      sortFn: sortByString((t) => etiquetaCarrierTarifa(t)),
      enableSorting: true,
      meta: { className: "hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => etiquetaCarrierTarifa(row.original),
    },
    {
      id: "contenedor",
      header: "Equipo / Unidad",
      accessorFn: (t) => etiquetaUnidadTarifa(t),
      enableSorting: true,
      meta: { className: "max-w-[150px]" },
      cell: ({ row }) => etiquetaUnidadTarifa(row.original),
    },
    {
      id: "transito",
      header: "Tránsito",
      accessorFn: (t) => t.transit_time_dias ?? -1,
      sortFn: sortByNumber((t) => t.transit_time_dias ?? -1),
      enableSorting: true,
      meta: { align: "right", className: "tabular-nums hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => (row.original.transit_time_dias != null ? `${row.original.transit_time_dias} días` : "—"),
    },
    {
      id: "diasLibres",
      header: "Días libres",
      accessorFn: (t) => t.dias_libres_demoras,
      sortFn: sortByNumber((t) => t.dias_libres_demoras),
      enableSorting: true,
      meta: { align: "right", className: "tabular-nums hidden 2xl:table-cell", headerClassName: "hidden 2xl:table-cell" },
      cell: ({ row }) => `${row.original.dias_libres_demoras} días`,
    },
    {
      id: "flete",
      header: "Flete base",
      accessorFn: (t) => Number(t.flete_base),
      sortFn: sortByNumber((t) => Number(t.flete_base)),
      enableSorting: true,
      meta: { align: "right", className: "tabular-nums whitespace-nowrap" },
      cell: ({ row }) =>
        `${row.original.moneda} ${formatNumber(Number(row.original.flete_base), { decimals: 2 })}`,
    },
    {
      id: "vigencia",
      header: "Vigencia",
      accessorFn: (t) => t.vigente_desde,
      sortFn: sortByDate((t) => t.vigente_desde),
      enableSorting: true,
      meta: { className: "text-xs text-muted-foreground whitespace-nowrap" },
      // UIB-14: mismo formato corto que el resto de la app (dd/MM/yy), no ISO crudo.
      cell: ({ row }) =>
        `${formatDate(row.original.vigente_desde, "dd/MM/yy")} → ${formatDate(row.original.vigente_hasta, "dd/MM/yy")}`,
    },
    {
      id: "acciones",
      header: "",
      meta: { width: "w-12", align: "right" },
      cell: ({ row }) => (
        <AgenteTarifaAcciones t={row.original} onEditar={onEditar} onDuplicar={onDuplicar} tarifaEnCarga={tarifaEnCarga} />
      ),
    },
  ]);
}

/** Menú de acciones de una tarifa (compartido entre tabla desktop y tarjeta móvil). */
export function AgenteTarifaAcciones({
  t, onEditar, onDuplicar, tarifaEnCarga,
}: { t: AgenteTarifaRow } & AgenteTarifasColumnsDeps) {
  if (tarifaEnCarga === t.id) return <span role="status" className="text-body-sm text-muted-foreground">Cargando recargos…</span>;
  const editable = (t.modo ?? "Marítimo") === "Marítimo" && (t.estado_aprobacion === "borrador" || t.estado_aprobacion === "rechazada");
  const { vencida } = resolverEstadoVigenciaTarifa({
    estadoAprobacion: t.estado_aprobacion, estado: t.estado, vigenteHasta: t.vigente_hasta, hoy: todayLocalISO(),
  });
  const etiquetaEditar = t.estado_aprobacion === "rechazada"
    ? "Corregir y reenviar"
    : vencida
      ? "Editar (vigencia vencida — actualízala)"
      : "Editar";
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Acciones de la tarifa ${etiquetaRutaTarifa(t)}`}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {editable && <DropdownMenuItem onClick={() => onEditar(t)}>{etiquetaEditar}</DropdownMenuItem>}
          <DropdownMenuItem onClick={() => onDuplicar(t)}>Duplicar como nueva</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
