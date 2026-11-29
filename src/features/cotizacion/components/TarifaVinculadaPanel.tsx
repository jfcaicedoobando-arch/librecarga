/**
 * Panel del Paso 1 del wizard de cotización: permite elegir/cambiar/quitar la
 * tarifa marítima del módulo Costeo y autollenar tránsito, días libres y
 * estado de carta garantía. La tarifa pasa a ser fuente de verdad; cualquier
 * edición manual posterior se marca en `tarifaOverride` para auditoría.
 *
 * Aplica sólo cuando `modo = Marítimo`.
 */
import { useState } from "react";
import { useFormContext } from "react-hook-form";
import { AlertCircle } from "lucide-react";

import { WizardSection } from "@/components/shared/WizardSection";
import { BuscarTarifaDialog } from "@/features/costeo/components/BuscarTarifaDialog";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import TarifaResumenHeredado from "./TarifaResumenHeredado";
import { useTarifaVinculada } from "@/features/cotizacion/hooks/useTarifaVinculada";
import SugerenciasTarifaInline from "./seccionRuta/SugerenciasTarifaInline";
import { desvincularTarifa } from "./seccionRuta/rutaPuertoHandlers";
import { aplicarTarifaAlForm } from "@/features/cotizacion/hooks/wizard/aplicarTarifaAlForm";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import type { TopTarifaRow } from "@/features/costeo/types";
import { resolveTipoContenedorId, computeTarifaWarnings, faltaCatalogoParaValidarTipo } from "./tarifaVinculadaPanel.helpers";
import { TarifaVinculadaEstadoConsulta } from "./TarifaVinculadaEstadoConsulta";
import { TarifaVinculadaResumen } from "./TarifaVinculadaResumen";
import { useSolicitudPricing } from "@/features/crm/hooks/usePricingCrm";
import { fechaVigenciaCarga } from "@/lib/date/fechaVigenciaCarga";

// ── Component ────────────────────────────────────────────────────────────────

interface Props {
  complete?: boolean;
  onTarifaAplicada?: (tarifa: TopTarifaRow) => void;
}

export default function TarifaVinculadaPanel({
  complete, onTarifaAplicada,
}: Props = {}) {
  const form = useFormContext<CotizacionFormValues>();
  const { watch, setValue, trigger } = form;
  const { data: tiposContenedor = [], isLoading: cargandoTipos } = useTiposContenedor();
  const [open, setOpen] = useState(false);

  const modo = watch("modo");
  const tarifaId = watch("tarifaId");
  const validez = watch("validezPropuesta");
  const tipoContenedorActual = watch("tipoContenedor");
  const solicitudId = watch("pricingSolicitudId");
  const solicitud = useSolicitudPricing(solicitudId ?? null);
  const fechaCarga = fechaVigenciaCarga(solicitud.data?.fecha_tentativa_carga);


  const { data: tarifa, isLoading, isFetching, isError, isSuccess, refetch } = useTarifaVinculada(tarifaId);
  const sinCatalogoParaValidar = faltaCatalogoParaValidarTipo(tarifa, tipoContenedorActual, tiposContenedor, cargandoTipos);

  const tipoContenedorIdInicial = resolveTipoContenedorId(
    tipoContenedorActual,
    tiposContenedor,
  );

  if (modo !== "Marítimo") return null;

  const aplicarTarifa = (row: TopTarifaRow) => {
    aplicarTarifaAlForm(setValue, trigger, row, validez);
    onTarifaAplicada?.(row);
  };


  // P2-5: los costos automáticos de la tarifa quitada NO se borran aquí; el
  // Paso 2 los marca como "de otra tarifa" y pide una decisión explícita.
  const quitarVinculo = () => desvincularTarifa(form);



  const { vencidaAntesDeValidez, tipoMismatch } = computeTarifaWarnings(
    tarifa,
    validez,
    tipoContenedorActual,
    tiposContenedor,
  );

  return (
    <WizardSection title="Tarifa marítima vinculada" complete={complete}>
      <div className="space-y-3">
        {!tarifaId && (
          <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="size-4 text-primary mt-0.5 shrink-0" />
              <div className="text-body">
                <p className="font-medium text-foreground">Tarifa requerida para continuar</p>
                <p className="text-muted-foreground">
                  Vincula una tarifa marítima vigente. Esto fija el costo real y
                  acelera la cotización auto-cargando flete y recargos al Paso 2.
                </p>
              </div>
            </div>
            <SugerenciasTarifaInline onElegirTarifa={aplicarTarifa} />
          </div>
        )}


        {tarifaId && (
          <TarifaVinculadaEstadoConsulta
            tieneDatos={!!tarifa}
            ausenciaConfirmada={isSuccess && tarifa === null}
            isLoading={isLoading} isFetching={isFetching} isError={isError}
            onRetry={() => void refetch()} onQuitar={quitarVinculo}
          />
        )}

        {tarifa && (
          <TarifaVinculadaResumen
            tarifa={tarifa}
            vencidaAntesDeValidez={vencidaAntesDeValidez}
            tipoMismatch={tipoMismatch}
            sinCatalogoParaValidar={sinCatalogoParaValidar}
            onCambiar={() => setOpen(true)}
            onQuitar={quitarVinculo}
          />
        )}

        {tarifa && <TarifaResumenHeredado tarifa={tarifa} />}
      </div>

      <BuscarTarifaDialog
        open={open && (!solicitudId || solicitud.isSuccess)}
        onOpenChange={setOpen}
        onElegir={aplicarTarifa}
        selectLabel="Usar esta tarifa"
        initial={{ tipoContenedorId: tipoContenedorIdInicial, fecha: fechaCarga }}
      />
    </WizardSection>
  );
}
