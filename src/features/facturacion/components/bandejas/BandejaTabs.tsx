/**
 * Fila de tabs del cockpit de Facturación (Fase 2).
 * Cada tab expone un badge con el conteo — sólo se muestra si > 0.
 * Los tonos ("warn", "danger") comunican urgencia sin ruido.
 */
import { useId } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Select, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectContent, SelectValue } from "@/components/ui/select";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { useHuecoFacturacionCount } from "@/features/facturacion/hooks";
import { useBandejaConteos } from "@/features/facturacion/hooks/useBandejas";
import { useProformasListasCount } from "@/features/facturacion/hooks/useProformasListas";

export type BandejaId =
  | "embarques-sin-factura" | "proformas-listas"
  | "por-timbrar"
  | "por-cobrar" | "vencidas" | "rep-pendientes"
  | "emitidas" | "notas" | "reps";

type GroupId = "preparar" | "cobrar" | "historico";

interface Def {
  id: BandejaId;
  label: string;
  hint?: string;
  tone: "default" | "warn" | "danger";
  group: GroupId;
}

const GROUP_LABELS: Record<GroupId, string> = {
  preparar: "Preparar",
  cobrar: "Cobrar",
  historico: "Histórico",
};

const GROUP_FIRST: Record<GroupId, BandejaId> = {
  preparar: "embarques-sin-factura",
  cobrar: "por-cobrar",
  historico: "emitidas",
};

// Sólo mostramos ayuda en las bandejas con criterio técnico no evidente.
// El resto usa un label auto-descriptivo (ley de Miller: menos ruido cognitivo).
const DEFS: Def[] = [
  { id: "embarques-sin-factura", label: "Embarques sin factura", hint: "Embarques cuyo contenedor ya llegó (ETA ≤ hoy) y aún no tienen CFDI. Necesitan factura para tener la papelería completa al cruzar aduana. Puede que falte generar la proforma o convertirla a factura.", tone: "warn", group: "preparar" },
  { id: "proformas-listas", label: "Proformas listas", tone: "warn", group: "preparar" },
  { id: "por-timbrar", label: "Por timbrar", hint: "Facturas en Borrador creadas en el sistema, pendientes de enviar a FacturApi (timbrado CFDI).", tone: "warn", group: "preparar" },
  
  { id: "por-cobrar", label: "Por cobrar", tone: "default", group: "cobrar" },
  { id: "vencidas", label: "Vencidas", tone: "danger", group: "cobrar" },
  { id: "rep-pendientes", label: "REP pendientes", hint: "Complementos de Pago (REP) para facturas PPD que faltan por timbrar.", tone: "danger", group: "cobrar" },
  { id: "emitidas", label: "Emitidas", tone: "default", group: "historico" },
  { id: "notas", label: "Notas de crédito", tone: "default", group: "historico" },
  { id: "reps", label: "REPs", hint: "Complementos de Pago (REP) ya timbrados ante el SAT. Consulta y descarga de PDF/XML; los pendientes por timbrar están en Cobrar → REP pendientes.", tone: "default", group: "historico" },
];

function badgeClass(tone: Def["tone"]): string {
  if (tone === "danger") return "bg-destructive/15 text-destructive";
  if (tone === "warn") return "bg-warning/15 text-warning";
  return "bg-muted text-muted-foreground";
}

type BadgeConteosMap = Partial<Record<BandejaId, number>>;
const groups: GroupId[] = ["preparar", "cobrar", "historico"];

function useBandejaBadgeConteos() {
  const { data: conteos, isError, isFetching, refetch } = useBandejaConteos();
  const hueco = useHuecoFacturacionCount();
  const proformas = useProformasListasCount();

  const counts: BadgeConteosMap = {
    "embarques-sin-factura": hueco.data ?? 0,
    "proformas-listas": proformas.data,
    "por-timbrar": conteos?.porTimbrar ?? 0,
    "por-cobrar": conteos?.porCobrar ?? 0,
    "vencidas": conteos?.vencidas ?? 0,
    "rep-pendientes": conteos?.repPendientes ?? 0,
  };
  return {
    counts,
    error: isError || hueco.isError || proformas.isError,
    tieneDatoAnterior: isError ? conteos !== undefined : hueco.isError ? hueco.data !== undefined : proformas.data !== undefined,
    actualizando: isFetching || hueco.isFetching || proformas.isFetching,
    reintentar: () => {
      if (isError) void refetch();
      if (hueco.isError) void hueco.refetch();
      if (proformas.isError) void proformas.refetch();
    },
  };
}

interface Props {
  activeBandeja: BandejaId;
  onSelect: (id: BandejaId) => void;
}

function SelectorBandeja({ activeBandeja, onSelect, counts }: Props & { counts: BadgeConteosMap }) {
  return <Select value={activeBandeja} onValueChange={value => {
    const opcion = DEFS.find(d => d.id === value);
    if (opcion) onSelect(opcion.id);
  }}>
    <SelectTrigger aria-label="Bandeja de facturación" className="min-h-11 md:hidden"><SelectValue /></SelectTrigger>
    <SelectContent>
      {groups.map(group => <SelectGroup key={group}>
        <SelectLabel>{GROUP_LABELS[group]}</SelectLabel>
        {DEFS.filter(d => d.group === group).map(d => <SelectItem key={d.id} value={d.id}>
          {d.label}{counts[d.id] ? " · " + counts[d.id] : ""}
        </SelectItem>)}
      </SelectGroup>)}
    </SelectContent>
  </Select>;
}

export function BandejaTabs({ activeBandeja, onSelect }: Props) {
  const { counts, error, tieneDatoAnterior, actualizando, reintentar } = useBandejaBadgeConteos();
  const movil = useIsMobile();
  const ayudaId = useId();

  const activeGroup = DEFS.find((d) => d.id === activeBandeja)?.group ?? "preparar";
  const definiciones = DEFS.filter((d) => d.group === activeGroup);
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
      {movil && <SelectorBandeja activeBandeja={activeBandeja} onSelect={onSelect} counts={counts} />}
      <div className="hidden flex-wrap gap-1 md:flex" role="group" aria-label="Etapa de facturación">
        {groups.map((group) => (
          <Button
            key={group}
            type="button"
            variant={activeGroup === group ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={activeGroup === group}
            onClick={() => { if (group !== activeGroup) onSelect(GROUP_FIRST[group]); }}
          >
            {GROUP_LABELS[group]}
          </Button>
        ))}
      </div>
      <TabsList variant="underline" aria-label={`Bandejas de ${GROUP_LABELS[activeGroup]}`} className="hidden h-auto flex-wrap items-stretch gap-2 border-b-0 px-1 md:flex">
        {definiciones.map((d) => {
          const count = counts[d.id];
          return (
            <TabsTrigger
              key={d.id}
              value={d.id}
              variant="underline"
              className="px-2 py-1.5 data-[state=active]:text-primary"
              aria-describedby={d.hint ? `${ayudaId}-${d.id}` : undefined}
            >
              <span className="flex items-center gap-1.5">
                {d.label}
                {typeof count === "number" && count > 0 && (
                  <span className={`text-label font-semibold rounded-full px-1.5 py-0.5 tabular-nums ${badgeClass(d.tone)}`}>
                    {count}
                  </span>
                )}
              </span>
            </TabsTrigger>
          );
        })}
      </TabsList>
      {definiciones.map((d) => d.hint && (
        <p key={d.id} id={`${ayudaId}-${d.id}`}
          className={d.id === activeBandeja ? "sr-only w-full text-body-sm text-muted-foreground md:not-sr-only md:pb-2" : "sr-only"}>
          {d.hint}
        </p>
      ))}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2 text-body-sm text-destructive">
          <span>{tieneDatoAnterior
            ? "No se pudieron actualizar los conteos. Se muestran los últimos disponibles."
            : "No se pudieron cargar los conteos."}</span>
          <Button type="button" variant="outline" size="sm" disabled={actualizando} onClick={reintentar}>
            Reintentar conteos
          </Button>
        </div>
      )}
    </div>
  );
}
