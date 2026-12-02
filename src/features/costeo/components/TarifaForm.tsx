/**
 * Formulario de alta/edición de tarifa marítima con sub-editor de recargos.
 * Todas las tarifas se capturan en USD (Fase 3).
 * Migrado a FormDialogShell (Ola 2 — Costeo).
 */
import { useCallback, useMemo, useState } from "react";
import { Tag } from "lucide-react";
import { TarifaFormFooter, TarifaTotalAside } from "./TarifaFormFooter";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { useCosteoAgentes } from "@/features/costeo/hooks/useCosteoAgentes";
import { useCosteoRutas } from "@/features/costeo/hooks/useCosteoRutas";
import { useCosteoTarifaMutations } from "@/features/costeo/hooks/useCosteoTarifas";
import { useNavieras, useTiposContenedor } from "@/features/catalogos/hooks";
import { agruparTiposParaSelector } from "@/features/catalogos/utils/tiposContenedorCanonico";
import { TarifaRecargosEditor } from "./TarifaRecargosEditor";
import {
  EntidadesFields, RutaTipoFields, NumerosFields, VigenciaFields,
} from "./TarifaFormFields";
import {
  buildInitialForm, calcularTotalesPorMoneda, esFormValido,
  calcularErrores, camposFaltantes, computeGuardarLabel,
  computeValido, getTituloModal, esTarifaSucia,
} from "./TarifaForm.helpers";
import { TarifaPricingFields } from "./TarifaPricingFields";
import { CotizarGuardarTarifa } from "./CotizarGuardarTarifa";
import { useTarifaFormReset } from "../hooks/useTarifaFormReset";
import { useTarifaSubmit } from "@/features/costeo/hooks/useTarifaSubmit";
import type { TarifaInput, TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { TarifaFormProps } from "./TarifaForm.types";



function instruccionGuardado(faltantes: string[], rutasBloqueadas: boolean): string | undefined {
  if (rutasBloqueadas) return "Espera a que estén disponibles las rutas.";
  return faltantes.length > 0 ? `Faltan: ${faltantes.join(", ")}` : undefined;
}

export function TarifaForm({ open, onOpenChange, onSaved, initial, tarifaId, agenteIdFijo, agenteNombreFijo, tituloOverride, rutasOverride, avisoRutas, organizationIdOverride }: TarifaFormProps) {
  const { data: agentesData = [] } = useCosteoAgentes();
  const { data: rutasData = [] } = useCosteoRutas();
  const { data: navieras = [] } = useNavieras();
  const { data: tipos = [] } = useTiposContenedor();
  const mutations = useCosteoTarifaMutations(organizationIdOverride);
  const { crear, crearMultiples, actualizar } = mutations;
  const agentes = agentesData;
  const rutas = rutasOverride ?? rutasData;

  const [form, setForm] = useState<TarifaInput>(() =>
    buildInitialForm(agenteIdFijo ? { ...initial, agente_id: agenteIdFijo } : initial),
  );
  const [rutaIds, setRutaIds] = useState<string[]>(() => (initial?.ruta_id ? [initial.ruta_id] : []));
  const [intentoEnvio, setIntentoEnvio] = useState(false);
  // Fotografía al abrir: base para detectar captura sin guardar.
  const [baseline, setBaseline] = useState<{ form: TarifaInput; rutaIds: string[] }>(() => ({
    form: buildInitialForm(agenteIdFijo ? { ...initial, agente_id: agenteIdFijo } : initial),
    rutaIds: initial?.ruta_id ? [initial.ruta_id] : [],
  }));

  const esEdicion = Boolean(tarifaId);
  const multiple = !esEdicion;
  const aplicarInicial = useCallback((ini: Partial<TarifaInput> | undefined) => {
    const inicial = buildInitialForm(ini);
    const rutasIniciales = ini?.ruta_id ? [ini.ruta_id] : [];
    setForm(inicial);
    setRutaIds(rutasIniciales);
    setBaseline({ form: inicial, rutaIds: rutasIniciales });
    setIntentoEnvio(false);
  }, []);

  useTarifaFormReset({ open, initial, agenteIdFijo, onReset: aplicarInicial });

  const totales = useMemo(() => calcularTotalesPorMoneda(form), [form]);
  const valido = !avisoRutas && computeValido(esFormValido(form, { skipRutaId: multiple }), multiple, rutaIds.length);
  const pendiente = [crear, crearMultiples, actualizar].some((m) => m.isPending);
  const sucio = esTarifaSucia(form, baseline.form, rutaIds, baseline.rutaIds);

  // Errores siempre calculados para validación reactiva.
  const erroresLive = calcularErrores(form, rutaIds.length, multiple);
  // Sólo se pintan los campos en rojo después del primer intento (evita "mar de rojo" al abrir).
  const errores = intentoEnvio ? erroresLive : undefined;
  const faltantes = camposFaltantes(erroresLive);
  const tooltipFaltantes = instruccionGuardado(faltantes, Boolean(avisoRutas));

  const ejecutarSubmit = useTarifaSubmit({
    mutations,
    form,
    rutaIds,
    esEdicion,
    tarifaId,
    onSuccess: () => { onSaved?.(); onOpenChange(false); },
    onPartialSuccess: (idsCreados) => {
      setRutaIds((prev) => prev.filter((id) => !idsCreados.has(id)));
      if (idsCreados.size > 0) onSaved?.();
    },
  });

  const enfocarPrimerInvalido = () => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>("#tarifa-form [aria-invalid='true']");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.focus();
    });
  };

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    setIntentoEnvio(true);
    if (!valido || pendiente) { enfocarPrimerInvalido(); return; }
    ejecutarSubmit();
  };

  // Clientes especiales: guarda una sola ruta y abre la cotización con la tarifa.
  const cotizarYGuardar = (onGuardada: (t: Awaited<ReturnType<typeof crear.mutateAsync>>) => void) => {
    setIntentoEnvio(true);
    if (!valido || pendiente || rutaIds.length !== 1) { enfocarPrimerInvalido(); return; }
    crear.mutate({ ...form, ruta_id: rutaIds[0] }, { onSuccess: (t) => { onSaved?.(); onOpenChange(false); onGuardada(t); } });
  };

  const guardarLabel = computeGuardarLabel({ pendiente, esEdicion, rutasCount: rutaIds.length });

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Tag}
      // Al guardar, `onSuccess` cierra con `onOpenChange(false)` directo: no
      // pasa por la guarda y por tanto no advierte.
      isDirty={sucio && !pendiente}
      // P2-A5: mientras guarda, X / Escape / clic fuera no cierran el modal.
      busy={pendiente}
      title={getTituloModal(tituloOverride, esEdicion)}
      description={multiple
        ? "Captura la tarifa una sola vez y elige una o varias rutas para generarlas en lote."
        : "Captura o edita la tarifa marítima con sus costos y condiciones."}
      size="2xl"
      headerAside={<TarifaTotalAside totales={totales} />}
      // El resumen de campos faltantes vive en el cuerpo desplazable (ver
      // abajo): en pantallas angostas (≤390px) el footer sólo trae botones,
      // así ninguno de los dos se comprime ni se corta.
      footer={
        <TarifaFormFooter pendiente={pendiente} valido={valido} rutasBloqueadas={Boolean(avisoRutas)}
          tooltipFaltantes={tooltipFaltantes} guardarLabel={guardarLabel} onCerrar={() => onOpenChange(false)} />
      }
    >
      <form id="tarifa-form" noValidate onSubmit={guardar} className="space-y-4">
        {!esEdicion && !agenteIdFijo && (
          <CotizarGuardarTarifa
            disabled={!valido || pendiente || rutaIds.length !== 1}
            variasRutas={rutaIds.length > 1}
            guardar={cotizarYGuardar}
          />
        )}
        <p id="tarifa-form-resumen" className="text-body-sm text-muted-foreground" aria-live="polite">
          {tooltipFaltantes ?? "Listo para guardar."}
        </p>
        <EntidadesFields form={form} setForm={setForm} agentes={agentes} navieras={navieras} errores={errores} agenteIdFijo={agenteIdFijo} agenteNombreFijo={agenteNombreFijo} />
        <RutaTipoFields
          form={form}
          setForm={setForm}
          rutas={rutas}
          tipos={agruparTiposParaSelector(tipos, form.tipo_contenedor_id)}
          errores={errores}
          multiple={multiple}
          rutaIds={rutaIds}
          onRutaIdsChange={setRutaIds}
          avisoRutas={avisoRutas}
        />
        <NumerosFields form={form} setForm={setForm} errores={errores} />
        <TarifaPricingFields form={form} setForm={setForm} />
        <VigenciaFields form={form} setForm={setForm} errores={errores} />

        <TarifaRecargosEditor
          value={form.recargos}
          onChange={(recargos: TarifaRecargoInput[]) => setForm({ ...form, recargos })}
          mostrarErrores={intentoEnvio}
        />

        <div>
          <Label htmlFor="tarifa-notas">Notas</Label>
          <Textarea
            id="tarifa-notas"
            value={form.notas ?? ""}
            onChange={(e) => setForm({ ...form, notas: e.target.value })}
            placeholder="Condiciones, restricciones, comentarios del agente…"
          />
        </div>
      </form>
    </FormDialogShell>
  );
}
