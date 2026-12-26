/**
 * Captura de una opción de tarifa (Pricing). Puede llenarse desde el catálogo
 * de Costeo o a mano. Sólo editable mientras la solicitud está enviada.
 */
import { useState } from "react";
import { Save, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Hint } from "@/components/shared/Hint";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { NavieraSelect } from "@/features/catalogos";
import { useEliminarOpcion, useGuardarOpcion, useTarifasPricing } from "@/features/crm/hooks/usePricingCrm";
import {
  OPCION_VACIA, type OpcionPricingForm, type OpcionPricingRow,
} from "@/features/crm/services/pricing/tiposPricing";
import {
  etiquetaTarifa, opcionDesdeTarifa,
} from "@/features/crm/services/pricing/tarifasParaPricing";
import { CampoLista, CampoSiNo, CampoTexto } from "./CamposPricing";
import { CargosPricingCampos } from "./CargosPricingCampos";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";

interface Props {
  solicitudId: string;
  organizationId: string;
  orden: number;
  opcion?: OpcionPricingRow;
  editable: boolean;
  onListo?: () => void;
}

function aForm(o?: OpcionPricingRow): OpcionPricingForm {
  if (!o) return OPCION_VACIA;
  const { id: _i, organization_id: _o, solicitud_id: _s, created_at: _c, updated_at: _u, created_by: _b, orden: _r, ...resto } = o;
  return resto;
}

function SelectorTarifaCatalogo({ idBase, tarifaId, editable, onElegir }: {
  idBase: string;
  tarifaId: string | null;
  editable: boolean;
  onElegir: (tarifa: NonNullable<ReturnType<typeof useTarifasPricing>["data"]>[number] | undefined) => void;
}) {
  const tarifas = useTarifasPricing(editable);
  if (!editable) return null;
  return (
    <div className="space-y-2">
      <CampoLista
        id={`${idBase}-tarifa`}
        label="Copiar de tarifa del catálogo (opcional)"
        value={tarifaId}
        opciones={(tarifas.data ?? []).map((t) => ({ value: t.id, label: etiquetaTarifa(t) }))}
        onChange={(id) => onElegir(tarifas.data?.find((x) => x.id === id))}
      />
      {tarifas.isError && (
        <ErrorStateInline
          title="No se pudo cargar el catálogo de tarifas"
          message="Puedes capturar la tarifa manualmente o reintentar."
          onRetry={() => void tarifas.refetch()}
          retrying={tarifas.isFetching}
        />
      )}
    </div>
  );
}

export function OpcionPricingEditor({ solicitudId, organizationId, orden, opcion, editable, onListo }: Props) {
  const [datos, setDatos] = useState<OpcionPricingForm>(() => aForm(opcion));
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const guardar = useGuardarOpcion();
  const eliminar = useEliminarOpcion();
  const set = (c: Partial<OpcionPricingForm>) => setDatos((p) => ({ ...p, ...c }));
  const idBase = `op-${opcion?.id ?? "nueva"}`;
  const off = !editable || guardar.isPending;

  const onGuardar = () =>
    guardar.mutate({ id: opcion?.id, solicitudId, organizationId, orden, datos }, { onSuccess: () => onListo?.() });

  const origenLabel = !editable ? "Solo lectura" : datos.tarifa_id ? "Del catálogo" : "Manual";
  const resumenRapido = [datos.ruta, datos.transito].filter(Boolean).join(" · ");

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-body">Opción {orden}</CardTitle>
            <Badge variant={datos.tarifa_id ? "info" : "neutral"} size="sm">{origenLabel}</Badge>
          </div>
          {resumenRapido && <p className="text-body-sm text-muted-foreground truncate">{resumenRapido}</p>}
        </div>
        {editable && opcion && (
          <Hint label="Quitar opción">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Quitar opción"
              loading={eliminar.isPending}
              onClick={() => setConfirmarQuitar(true)}
            >
              <Trash2 className="size-4 text-destructive" aria-hidden />
            </Button>
          </Hint>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <SelectorTarifaCatalogo
          idBase={idBase}
          tarifaId={datos.tarifa_id ?? null}
          editable={editable}
          onElegir={(t) => setDatos((p) => (t ? opcionDesdeTarifa(p, t) : { ...p, tarifa_id: null }))}
        />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <CampoTexto id={`${idBase}-agente`} label="Agente" disabled={off} value={datos.agente}
            onChange={(v) => set({ agente: v || null })} />
          <div className="space-y-1.5">
            <span className="block text-body-sm font-medium leading-none">Naviera</span>
            <NavieraSelect value={datos.naviera_id ?? null} disabled={off} onSelect={(n) => set({ naviera_id: n.id })} />
          </div>
          <CampoSiNo id={`${idBase}-carta`} label="Carta garantía" disabled={off} value={datos.carta_garantia}
            onChange={(v) => set({ carta_garantia: v })} />
          <CampoTexto id={`${idBase}-transito`} label="Tiempo de tránsito" disabled={off} value={datos.transito}
            onChange={(v) => set({ transito: v || null })} />
          <CampoTexto id={`${idBase}-ruta`} label="Ruta" disabled={off} value={datos.ruta}
            onChange={(v) => set({ ruta: v || null })} />
        </div>
        <CargosPricingCampos idBase={idBase} datos={datos} set={set} disabled={off} />
        {editable && (
          <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-body-sm text-muted-foreground">
              Guarda cada opción para conservar sus tarifas y recargos.
            </p>
            <Button type="button" className="w-full sm:w-auto" onClick={onGuardar} loading={guardar.isPending}>
              <Save className="size-4 mr-1.5" aria-hidden />
              {guardar.isPending ? "Guardando…" : "Guardar opción"}
            </Button>
          </div>
        )}
      </CardContent>
      {editable && opcion && (
        <ConfirmActionDialog
          open={confirmarQuitar}
          onOpenChange={(o) => { if (!o && !eliminar.isPending) setConfirmarQuitar(false); }}
          title={`¿Quitar la opción ${orden}?`}
          description="Se eliminará esta opción y sus cargos capturados de la solicitud."
          confirmLabel="Quitar opción"
          variant="destructive"
          isPending={eliminar.isPending}
          onConfirm={() => eliminar.mutate({ id: opcion.id, solicitudId }, { onSuccess: () => setConfirmarQuitar(false) })}
        />
      )}
    </Card>
  );
}
