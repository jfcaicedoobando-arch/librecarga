import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/errors";
import { Plane, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericInput, NullableNumericInput } from "@/components/shared/NumericInput";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { invalidateTarifasGraph } from "@/features/costeo/hooks/invalidateTarifasGraph";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { useCosteoAgentes } from "@/features/costeo/hooks/useCosteoAgentes";
import { crearTarifaMultimodo } from "@/features/costeo/services/tarifas/crearMultimodo";
import { MONEDAS_TARIFA_MULTIMODO, faltantesTarifaMultimodo, usaTramos, type TarifaMultimodoForm } from "@/features/costeo/domain/tarifaMultimodo";
import { AgenteProvisionalDialog } from "@/features/costeo/components/AgenteProvisionalDialog";
import { CamposRutaMultimodo } from "./CamposRutaMultimodo";
import { TramosPesoEditor } from "./TramosPesoEditor";
import { TarifaRecargosEditor } from "@/features/costeo/components/TarifaRecargosEditor";
import type { TarifaRecargoInput } from "@/features/costeo/services/tarifas";

const VACIO: TarifaMultimodoForm = {
  modo: "Aéreo", agente_id: "", moneda: "USD", origen: "", destino: "", aerolinea: "",
  submodalidad: "", tipo_unidad: "", flete_base: 0, minimo: null,
  vigente_desde: "", vigente_hasta: "", transit_time_dias: null, tramos: [],
};
const CAMPOS_REINICIADOS = [
  "origen", "destino", "aerolinea", "submodalidad", "tipo_unidad", "escalas", "tipo_aeronave",
  "flete_base", "minimo", "vigente_desde", "vigente_hasta", "transit_time_dias", "tramos",
] as const;

interface Props {
  open: boolean; onOpenChange: (o: boolean) => void;
  /** Valores iniciales (p. ej. respuesta aérea de una solicitud de Pricing). */
  recargosIniciales?: TarifaRecargoInput[];
  inicial?: Partial<TarifaMultimodoForm>; onSaved?: () => void;
  organizationIdOverride?: string; agenteIdFijo?: string; agenteNombreFijo?: string; tituloOverride?: string;
}

function EstadoAgentes({ consulta }: { consulta: ReturnType<typeof useCosteoAgentes> }) {
  if (consulta.isError) return <ErrorStateInline title="No se pudieron consultar los agentes"
    message="Reintenta para consultar el catálogo." onRetry={() => void consulta.refetch()} retrying={consulta.isFetching} />;
  if (consulta.isLoading) return <p role="status" className="text-body-sm text-muted-foreground">Cargando agentes…</p>;
  if (!consulta.data?.length) return <EmptyStateInline message="No hay agentes disponibles." density="compact" />;
  return null;
}

function AgenteMultimodoField({
  agenteIdFijo, agenteNombreFijo, value, consulta, pending, onChange, onAbrirProvisional,
}: {
  agenteIdFijo?: string; agenteNombreFijo?: string; value: string;
  consulta: ReturnType<typeof useCosteoAgentes>; pending: boolean;
  onChange: (id: string) => void; onAbrirProvisional: () => void;
}) {
  const agentes = consulta.data ?? [];
  return (
    <div><Label htmlFor="mm-agente">Agente *</Label>
      {agenteIdFijo ? (
        <Input id="mm-agente" value={agenteNombreFijo ?? ""} readOnly disabled />
      ) : (
        <>
          <Select value={value || undefined} disabled={agentes.length === 0} onValueChange={onChange}>
            <SelectTrigger id="mm-agente"><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>{agentes.map((a) => <SelectItem key={a.id} value={a.id}>{a.nombre}</SelectItem>)}</SelectContent>
          </Select>
          <EstadoAgentes consulta={consulta} />
          {!pending && (
            <Button type="button" variant="ghost" size="sm" className="mt-1 min-h-11 px-1 text-label text-muted-foreground md:h-7 md:min-h-0" onClick={onAbrirProvisional}>
              <Plus className="mr-1 size-3" /> Agente provisional
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export function NuevaTarifaMultimodoDialog({
  open, onOpenChange, inicial, recargosIniciales, onSaved, organizationIdOverride, agenteIdFijo, agenteNombreFijo, tituloOverride,
}: Props) {
  const base = useMemo<TarifaMultimodoForm>(
    () => ({ ...VACIO, ...inicial, ...(agenteIdFijo ? { agente_id: agenteIdFijo } : {}) }),
    [inicial, agenteIdFijo],
  );
  const [f, setF] = useState<TarifaMultimodoForm>(base);
  const [recargos, setRecargos] = useState<TarifaRecargoInput[]>(recargosIniciales ?? []);
  const [modoPendiente, setModoPendiente] = useState<TarifaMultimodoForm["modo"] | null>(null);
  const [agenteProvOpen, setAgenteProvOpen] = useState(false);
  const [fechasInv, setFechasInv] = useState({ desde: false, hasta: false });
  const fechaInvalida = fechasInv.desde || fechasInv.hasta;
  const wasOpenRef = useRef(open);
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened || !open) { setF(base); setRecargos(recargosIniciales ?? []); setModoPendiente(null); setAgenteProvOpen(false); setFechasInv({ desde: false, hasta: false }); }
  }, [open, base, recargosIniciales]);
  const set = (p: Partial<TarifaMultimodoForm>) => setF((prev) => ({ ...prev, ...p }));
  const { organizationId: orgCtx } = useOrganization();
  const organizationId = organizationIdOverride ?? orgCtx;
  const consultaAgentes = useCosteoAgentes();
  const qc = useQueryClient();
  const faltan = faltantesTarifaMultimodo(f);
  const m = useMutation({
    mutationFn: () => {
      if (!organizationId) throw new Error("Selecciona una empresa antes de guardar.");
      return crearTarifaMultimodo(organizationId, f, recargos);
    },
    onSuccess: () => {
      void invalidateTarifasGraph(qc);
      notifySuccess(undefined, { title: "Tarifa guardada" });
      onSaved?.(); setF(base); setRecargos([]); onOpenChange(false);
    },
    onError: (error: Error) => notifyError(undefined, {
      title: "No se pudo guardar", description: getErrorMessage(error), error, method: "crearTarifaMultimodo",
    }),
  });
  const aplicarModo = (modo: TarifaMultimodoForm["modo"]) => {
    setRecargos([]);
    setF({ ...base, agente_id: f.agente_id, moneda: f.moneda, modo, tipo_aeronave: null });
  };
  const cambiarModo = (modo: TarifaMultimodoForm["modo"]) => {
    if (recargos.length > 0 || CAMPOS_REINICIADOS.some((campo) => f[campo] !== base[campo])) setModoPendiente(modo);
    else aplicarModo(modo);
  };
  const isDirty = JSON.stringify(f) !== JSON.stringify(base)
    || JSON.stringify(recargos) !== JSON.stringify(recargosIniciales ?? []);
  const porKg = usaTramos(f);
  return (
    <>
    <FormDialogShell open={open} onOpenChange={onOpenChange} icon={Plane} size="2xl"
      title={tituloOverride ?? "Nueva tarifa aérea o terrestre"} description="Elige la moneda de la tarifa base. Los recargos locales se capturan en MXN y los internacionales en USD."
      isDirty={isDirty} busy={m.isPending} formId="tarifa-multimodo"
      onSubmit={(e) => { e.preventDefault(); if (!m.isPending && faltan.length === 0 && !fechaInvalida) m.mutate(); }}
      footer={<>
        <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={m.isPending} />
        <Button type="submit" form="tarifa-multimodo" disabled={m.isPending || faltan.length > 0 || fechaInvalida} loading={m.isPending}>Guardar</Button>
      </>}>
      <FormDialogSection title="Ruta">
        <div><Label htmlFor="mm-modo">Modo *</Label>
          <Select value={f.modo} disabled={m.isPending} onValueChange={(v) => cambiarModo(v as TarifaMultimodoForm["modo"])}>
            <SelectTrigger id="mm-modo"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="Aéreo">Aéreo</SelectItem><SelectItem value="Terrestre">Terrestre</SelectItem></SelectContent>
          </Select></div>
        <AgenteMultimodoField
          agenteIdFijo={agenteIdFijo} agenteNombreFijo={agenteNombreFijo}
          value={f.agente_id} consulta={consultaAgentes} pending={m.isPending}
          onChange={(v) => set({ agente_id: v })} onAbrirProvisional={() => setAgenteProvOpen(true)}
        />
        <CamposRutaMultimodo f={f} set={set} />
      </FormDialogSection>
      <FormDialogSection title="Precio">
        <div><Label htmlFor="mm-moneda">Moneda *</Label>
          <Select value={f.moneda} onValueChange={(v) => set({ moneda: v as TarifaMultimodoForm["moneda"] })}>
            <SelectTrigger id="mm-moneda"><SelectValue /></SelectTrigger>
            <SelectContent>{MONEDAS_TARIFA_MULTIMODO.map((mon) => <SelectItem key={mon} value={mon}>{mon}</SelectItem>)}</SelectContent>
          </Select></div>
        <div><Label htmlFor="mm-flete">{porKg ? `Precio base por kg (${f.moneda}) *` : `Precio por viaje (${f.moneda}) *`}</Label>
          <NumericInput id="mm-flete" decimals maxDecimals={2} value={f.flete_base} onChange={(n) => set({ flete_base: n })} className="h-10" /></div>
        <div><Label htmlFor="mm-min">Mínimo por embarque ({f.moneda})</Label>
          <NullableNumericInput id="mm-min" decimals maxDecimals={2} value={f.minimo} onChange={(n) => set({ minimo: n })} /></div>
        <div><Label htmlFor="mm-vigente-desde">Vigente desde *</Label>
          <DatePickerMx id="mm-vigente-desde" aria-label="Vigente desde" calendarLabel="Abrir calendario de vigencia desde" disabled={m.isPending}
            calendarMax={f.vigente_hasta || undefined} value={f.vigente_desde} onInvalidChange={(inv) => setFechasInv((p) => ({ ...p, desde: inv }))} onChange={(v) => set({ vigente_desde: v ?? "" })} /></div>
        <div><Label htmlFor="mm-vigente-hasta">Vigente hasta *</Label>
          <DatePickerMx id="mm-vigente-hasta" aria-label="Vigente hasta" calendarLabel="Abrir calendario de vigencia hasta" disabled={m.isPending}
            calendarMin={f.vigente_desde || undefined} value={f.vigente_hasta} onInvalidChange={(inv) => setFechasInv((p) => ({ ...p, hasta: inv }))} onChange={(v) => set({ vigente_hasta: v ?? "" })} /></div>
        <div><Label htmlFor="mm-tt">Tiempo de tránsito (días)</Label>
          <NullableNumericInput id="mm-tt" value={f.transit_time_dias} onChange={(n) => set({ transit_time_dias: n })} /></div>
      </FormDialogSection>
      {porKg && (
        <FormDialogSection title="Precios por rango de peso" description="Se aplica el rango más alto que no exceda el peso tasable." cols={1}>
          <TramosPesoEditor moneda={f.moneda} tramos={f.tramos} onChange={(tramos) => set({ tramos })} />
        </FormDialogSection>
      )}
      <FormDialogSection title="Recargos" description="Se suman al flete en el desglose de la cotización." cols={1}>
        <TarifaRecargosEditor value={recargos} onChange={setRecargos} modo={f.modo} moneda={f.moneda} />
      </FormDialogSection>
      {faltan.length > 0 && <p className="text-body-sm text-muted-foreground">Falta: {faltan.join(", ")}</p>}
    </FormDialogShell>
    <AgenteProvisionalDialog open={agenteProvOpen} onOpenChange={setAgenteProvOpen} hideTrigger onCreado={(v) => set({ agente_id: v })} />
    <ConfirmActionDialog open={open && modoPendiente !== null}
      onOpenChange={(sigueAbierto) => { if (!sigueAbierto) setModoPendiente(null); }}
      title={`¿Cambiar el modo a ${modoPendiente ?? ""}?`}
      description="Se descartarán los cambios de ruta, vigencia, precios, tramos y recargos. El agente y la moneda se conservan."
      cancelLabel="Conservar captura" confirmLabel="Cambiar modo" variant="destructive"
      onConfirm={() => { if (modoPendiente) aplicarModo(modoPendiente); setModoPendiente(null); }} />
    </>
  );
}
