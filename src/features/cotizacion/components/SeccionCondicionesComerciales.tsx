/**
 * v13.47.2 — Sección "Condiciones comerciales" del Paso 1 (sólo marítimo).
 *
 * Se renderiza DESPUÉS de TarifaVinculadaPanel porque sus campos dependen
 * de la tarifa elegida:
 *   - Ruta del barco (rutaTexto): se autollena con "origen → destino" al
 *     aplicar tarifa; editable por el comercial si lo necesita.
 *   - Validez de la propuesta: limitada por `tarifa.vigente_hasta`.
 *   - Seguro + valor de mercancía.
 *
 * Sin tarifa vinculada, los campos quedan deshabilitados con un hint.
 */
import { formatFechaDia } from "@/lib/formatters";
import { useEffect, useMemo } from "react";
import { useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { dateToIso, isoToDate } from "@/components/ui/date-picker-mx-helpers";
import { cn } from "@/lib/utils";
import { Lock } from "lucide-react";
import { WizardSection } from "@/components/shared/WizardSection";
import { FormField } from "@/components/shared/FormField";
import { marcarOverride } from "./seccionRuta/overrideHelpers";
import SeguroBlock from "./seccionRuta/SeguroBlock";
import type { CotizacionFormValues } from "@/features/cotizacion/hooks";
import { useTarifaVinculada } from "@/features/cotizacion/hooks/useTarifaVinculada";

function parseVigenteHasta(s: string | null | undefined): Date | null {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

export default function SeccionCondicionesComerciales({ complete }: { complete?: boolean } = {}) {
  const ctx = useFormContext<CotizacionFormValues>();
  const { watch, setValue, setError, clearErrors, formState: { errors } } = ctx;

  const tarifaId = watch("tarifaId");
  const validezPropuesta = watch("validezPropuesta");
  const seguro = watch("seguro");
  const rutaTexto = watch("rutaTexto");
  const tipoEmbarque = watch("tipoEmbarque");

  // v13.299.2: en LCL no hay tarifa vinculada (el flete se captura manual),
  // así que las condiciones comerciales deben quedar habilitadas de todos modos.
  const esLcl = tipoEmbarque === "LCL";
  const tieneTarifa = !!tarifaId;
  const camposHabilitados = tieneTarifa || esLcl;
  const { data: tarifaVinc } = useTarifaVinculada(tarifaId);
  const tarifaHasta = useMemo(
    () => parseVigenteHasta(tarifaVinc?.vigente_hasta ?? null),
    [tarifaVinc?.vigente_hasta],
  );

  // Clamping de validez si excede vigencia de tarifa (heredado de SeccionRutaCotizacion).
  useEffect(() => {
    if (!tarifaHasta || !(validezPropuesta instanceof Date)) return;
    // Comparación por timestamp: evita reescrituras cuando la fecha ya quedó
    // ajustada (dos objetos Date distintos con el mismo instante).
    if (validezPropuesta.getTime() > tarifaHasta.getTime()) {
      setValue("validezPropuesta", tarifaHasta, { shouldValidate: true, shouldDirty: true });
    }
  }, [tarifaHasta, validezPropuesta, setValue]);

  const hoy = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  return (
    <WizardSection title="Condiciones comerciales" complete={complete}>
      {!camposHabilitados && (
        <div className="flex items-start gap-2 rounded-md border border-muted bg-muted/30 p-3 text-body text-muted-foreground">
          <Lock className="size-4 mt-0.5 shrink-0" />
          <span>
            Selecciona una tarifa para definir la ruta del barco, la validez de la propuesta y el seguro.
          </span>
        </div>
      )}

      <div
        className={cn(
          "grid grid-cols-1 md:grid-cols-2 gap-4",
          !camposHabilitados && "opacity-60 pointer-events-none",
        )}
      >
        <FormField label="Ruta del barco" span={2}>
          <Input
            value={rutaTexto}
            onChange={(e) => {
              setValue("rutaTexto", e.target.value, { shouldValidate: true, shouldDirty: true });
              if (tieneTarifa) marcarOverride(ctx, "rutaTexto");
            }}
            placeholder="Ej. Shanghai → Manzanillo (directo)"
            disabled={!camposHabilitados}
          />
          {tieneTarifa && (
            <p className="text-body-sm text-muted-foreground mt-1">
              Sugerida desde la tarifa. Si la editas, tu texto se conserva al cambiar puerto o quitar la tarifa.
            </p>
          )}
        </FormField>

        {/* VF-09: la validez bloquea la sección en marítimo → se marca con `*`. */}
        <FormField
          label="Validez de la propuesta"
          required
          error={errors.validezPropuesta?.type === "manual" ? undefined : errors.validezPropuesta?.message}
        >
          <DatePickerMx
            value={validezPropuesta ? dateToIso(validezPropuesta) : ""}
            onChange={(iso) => setValue("validezPropuesta", iso ? isoToDate(iso) : undefined, { shouldValidate: true, shouldDirty: true })}
            disabled={!camposHabilitados}
            calendarMin={dateToIso(hoy)}
            calendarMax={tarifaHasta ? dateToIso(tarifaHasta) : undefined}
            min={dateToIso(hoy)}
            max={tarifaHasta ? dateToIso(tarifaHasta) : undefined}
            onInvalidChange={(invalid) => {
              if (invalid) setError("validezPropuesta", { type: "manual", message: "Fecha inválida. Usa DD/MM/AAAA." });
              else clearErrors("validezPropuesta");
            }}
            calendarLabel="Elegir validez de la propuesta"
            className="w-full"
          />
          {tarifaHasta && (
            <p className="text-body-sm text-muted-foreground mt-1">
              Máximo {formatFechaDia(tarifaHasta)} según la tarifa vinculada.
            </p>
          )}
        </FormField>

        <SeguroBlock ctx={ctx} seguro={seguro} />
      </div>
    </WizardSection>
  );
}
