import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { UseFormGetValues } from "react-hook-form";
import { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import type { TopTarifaRow } from "@/features/costeo/types";
import { buildCostosDesdeTarifa } from "@/features/cotizacion/domain/buildCostosDesdeTarifa";
import { reemplazarCostosAutoTarifa } from "@/features/cotizacion/domain/costosAutoGenerados";
import { fetchTarifaVinculada } from "@/features/cotizacion/services/tarifaVinculada";
import { buildCostosMultimodo } from "@/features/cotizacion/domain/buildCostosMultimodo";
import { NOTA_AUTO_ALMACENAJE } from "@/features/cotizacion/domain/buildCostosAlmacenaje";
import type { TarifaMultimodoCosteo } from "@/features/cotizacion/domain/fleteMultimodo";
import { fetchTarifaMultimodoVinculada } from "@/features/cotizacion/services/tarifaMultimodoVinculada";
import type { CotizacionFormValues, FilaCostoLocal } from "@/features/cotizacion/types";
import { resumenDimensionesAereas } from "@/features/cotizacion/domain/medidasAereas";
import { esIncotermSinFleteVenta } from "@/features/cotizacion/utils/incotermRules";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { notifyError } from "@/lib/ui/appFeedback";

export const CAMPOS_COSTO_TARIFA = [
  "tarifaId", "modo", "incoterm", "tipoEmbarque", "numContenedores",
  "tipoContenedor", "puertoOrigenId", "puertoDestinoId", "pesoKg", "volumenM3", "dimensionesAereas",
] as const;

type FaseCarga = "cargando" | "lista" | "error";
type EstadoCarga = { firma: string; fase: FaseCarga };

interface Args {
  getValues: UseFormGetValues<CotizacionFormValues>;
  captura: readonly unknown[];
  markup: number;
  setFilas: Dispatch<SetStateAction<FilaCostoLocal[]>>;
}

interface SolicitudCarga {
  seleccionada?: TopTarifaRow;
  soloSiVacio?: boolean;
}

function firmaTarifa(captura: readonly unknown[], markup: number): string {
  return JSON.stringify([...captura, markup]);
}

const MODOS_CON_TARIFA = new Set<unknown>(["Marítimo", "Aéreo", "Terrestre"]);

function capturarCosteoTarifa(getValues: Args["getValues"], seleccionada?: TopTarifaRow) {
  const valores = getValues(CAMPOS_COSTO_TARIFA);
  const [tarifaId, modo, incoterm, tipoEmbarque, numContenedores] = valores;
  if (!tarifaId || !MODOS_CON_TARIFA.has(modo) || esIncotermSinFleteVenta(incoterm, modo)) return null;
  if (seleccionada && seleccionada.id !== tarifaId) return null;
  const dims = (valores[10]) ?? [];
  const volumenM3 = modo === "Aéreo"
    ? (resumenDimensionesAereas(dims).volumenM3 || Number(valores[9]) || 0)
    : Number(valores[9]) || 0;
  const carga = { pesoKg: Number(valores[8]) || 0, volumenM3, viajes: Number(numContenedores) || 1 };
  return { valores, tarifaId, modo, tipoEmbarque, carga, cantidad: Math.max(1, Number(numContenedores) || 1) };
}

function identificarTarifaCosteo(multimodo: TarifaMultimodoCosteo | null, tarifa: TopTarifaRow | null) {
  if (multimodo) return { tipo: "multimodo", tarifa: multimodo } as const;
  if (!tarifa) throw new Error("La tarifa vinculada ya no está disponible.");
  return { tipo: "base", tarifa } as const;
}

/** Una instancia por wizard para selección, precarga y recálculo. */
export function useCargaCostosTarifa({ getValues, captura, markup, setFilas }: Args) {
  const [estado, setEstado] = useState<EstadoCarga>();
  const [firmaAplicada, setFirmaAplicada] = useState<string>();
  const solicitudVigente = useRef<{ firma: string } | null>(null);
  const markupVigente = useRef(markup);
  const firmaActual = firmaTarifa(captura, markup);

  useEffect(() => {
    markupVigente.current = markup;
    if (solicitudVigente.current && solicitudVigente.current.firma !== firmaActual) {
      solicitudVigente.current = null;
      setEstado(undefined);
    }
  }, [firmaActual, markup]);
  useEffect(() => () => { solicitudVigente.current = null; }, []);

  const cargar = useCallback(async ({ seleccionada, soloSiVacio }: SolicitudCarga = {}) => {
    const seleccion = capturarCosteoTarifa(getValues, seleccionada);
    if (!seleccion) return;
    const { valores, tarifaId, modo, tipoEmbarque, cantidad, carga } = seleccion;
    const markupCapturado = markupVigente.current;
    const solicitud = { firma: firmaTarifa(valores, markupCapturado) };
    if (soloSiVacio && solicitudVigente.current?.firma === solicitud.firma) return;
    solicitudVigente.current = solicitud;
    const scope = captureAuthOperationScope();
    const vigente = () => solicitudVigente.current === solicitud && scope.isCurrent()
      && firmaTarifa(getValues(CAMPOS_COSTO_TARIFA), markupVigente.current) === solicitud.firma;
    const limpiarSolicitudSiCambioContexto = () => {
      if (solicitudVigente.current === solicitud && !scope.isCurrent()) {
        solicitudVigente.current = null;
        setEstado(undefined);
      }
    };
    const finalizarCarga = (nuevas?: FilaCostoLocal[]) => {
      if (nuevas) {
        setFirmaAplicada(solicitud.firma);
        setFilas(prev => {
          const soloAlmacenaje = prev.length > 0 && prev.every((f) => f.notas === NOTA_AUTO_ALMACENAJE);
          return vigente() && (!soloSiVacio || prev.length === 0 || soloAlmacenaje)
            ? reemplazarCostosAutoTarifa(prev, nuevas) : prev;
        });
      }
      setEstado({ ...solicitud, fase: "lista" });
    };
    const registrarFalloCarga = (error: unknown) => {
      if (!vigente()) return;
      setEstado({ ...solicitud, fase: "error" });
      notifyError(undefined, {
        title: "No se pudieron cargar los costos de la tarifa",
        description: "Puedes reintentar en Costos y utilidad. Tus costos capturados a mano se conservan.",
        error,
        method: "COTIZACION_CARGAR_COSTOS_TARIFA",
      });
    };
    setEstado({ ...solicitud, fase: "cargando" });

    try {
      const multimodo = modo !== "Marítimo" ? await fetchTarifaMultimodoVinculada(tarifaId) : null;
      if (!vigente()) return;
      // Una tarifa marítima retenida nunca genera costos en una cotización aérea o terrestre.
      if (modo !== "Marítimo" && !multimodo) {
        finalizarCarga();
        return;
      }
      const tarifa = multimodo ? null : seleccionada ?? await fetchTarifaVinculada(tarifaId);
      if (!vigente()) return;
      const fuente = identificarTarifaCosteo(multimodo, tarifa);
      const recargos = await fetchRecargosDeTarifa(tarifaId);
      if (!vigente()) return;
      const nuevas = fuente.tipo === "multimodo"
        ? buildCostosMultimodo({ tarifa: fuente.tarifa, recargos, markup: markupCapturado, carga })
        : buildCostosDesdeTarifa({ tarifa: fuente.tarifa, recargos, markup: markupCapturado, cantidad, tipoEmbarque, modo });
      finalizarCarga(nuevas);
    } catch (error) {
      registrarFalloCarga(error);
    } finally {
      limpiarSolicitudSiCambioContexto();
    }
  }, [getValues, setFilas]);

  const cambioCaptura = firmaAplicada !== undefined && firmaAplicada !== firmaActual;
  return { cargar, fase: estado?.firma === firmaActual ? estado.fase : undefined, firmaActual, cambioCaptura };
}
