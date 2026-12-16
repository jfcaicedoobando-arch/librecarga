/**
 * Controller del <DialogGenerarProforma/>: estado del wizard de 2 pasos
 * (selección → confirmación), totales, IVA por concepto y submit.
 * El submit completo (crear proforma + generar PDF) vive en
 * `submitProformaDialog.ts` para mantener este hook bajo Power-of-10 (≤200 líneas).
 */
import type { ConceptoVentaFacturacion as ConceptoVenta } from "@/features/embarques/types/embarque";
import { useState, useMemo, useEffect, useRef } from "react";
import { useTasaIVA } from "@/features/catalogos/hooks/useTasaIVA";
import { useCrearProforma } from "@/features/embarques/hooks/useProformas";
import {
  useDiasCreditoCliente,
  useFetchClienteParaPdf,
} from "@/features/embarques/hooks/useProformaDialog";
import { useContenedoresEmbarque } from "@/features/embarques/hooks/useContenedoresEmbarque";
import {
  filtrarPorContenedor,
  type FiltroContenedor,
} from "@/features/embarques/domain/conceptosPorContenedor";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";
import { ProformaValidationError } from "@/features/embarques/services/submitProformaDialog";
import { useProformaGeneracion } from "./useProformaGeneracion";
import { tratamientoIvaPendiente } from "@/lib/financial/etiquetaTratamientoFila";
import { notifyError, notifyWarning } from "@/lib/ui/appFeedback";
import { useProformaTcRecovery, esErrorTcRequerido } from "./useProformaTcRecovery";
import { useProformaTcReintento } from "./useProformaTcReintento";
import {
  calcularTotalesProforma,
  buildInitialProformaState,
} from "./useDialogGenerarProformaController.helpers";

import type { Tables } from "@/integrations/supabase/types";

type EmbarqueRow = Tables<"embarques">;

export type PasoProformaDialog = "seleccion" | "confirmacion";

export function useDialogGenerarProformaController(
  open: boolean,
  embarque: EmbarqueRow,
  conceptosPendientes: ConceptoVenta[],
  onClose: () => void,
  { initialFiltroContenedor = "todos", initialNotas = "", initialConceptoIds }: {
    initialFiltroContenedor?: FiltroContenedor; initialNotas?: string; initialConceptoIds?: string[];
  } = {},
) {
  const tasaIva = useTasaIVA();
  const crearProforma = useCrearProforma();
  const fetchClienteParaPdfCached = useFetchClienteParaPdf();
  const { data: diasCreditoDefault, error: errorCredito, isFetching: consultandoCredito } =
    useDiasCreditoCliente(embarque.cliente_id, open);
  const creditoDisponible = !errorCredito && !consultandoCredito && diasCreditoDefault !== undefined;
  const { data: contenedores = [] } = useContenedoresEmbarque(embarque.id);
  const tcRecovery = useProformaTcRecovery(embarque.id);
  const generacion = useProformaGeneracion();
  const { reiniciar } = generacion;

  const [paso, setPaso] = useState<PasoProformaDialog>("seleccion");
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [notas, setNotas] = useState("");
  const [filtroContenedor, setFiltroContenedor] = useState<FiltroContenedor>("todos");

  // v13.303.80: diasCredito y operador NO son editables en el modal — provienen
  // de la fuente única de verdad (clientes.dias_credito / embarques.operador).
  const diasCredito = diasCreditoDefault != null ? String(diasCreditoDefault) : "";

  // Conceptos visibles según el filtro de contenedor
  const conceptosVisibles = useMemo(
    () => filtrarPorContenedor(conceptosPendientes, filtroContenedor),
    [conceptosPendientes, filtroContenedor],
  );

  // Fix v12.94.2: solo reinicializar el state al pasar de cerrado→abierto.
  // Antes este efecto dependía de `conceptosPendientes`, y un refetch de React
  // Query durante el diálogo borraba los toggles de IVA del usuario provocando
  // proformas con IVA en cero pese a estar marcado en pantalla.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      setPaso("seleccion");
      setFiltroContenedor(initialFiltroContenedor);
      const init = buildInitialProformaState(conceptosPendientes, initialFiltroContenedor);
      setSeleccionados(new Set([...init.seleccionados].filter((id) => !initialConceptoIds || initialConceptoIds.includes(id))));
      setNotas(initialNotas);
      reiniciar();
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
    }
  }, [open, conceptosPendientes, initialFiltroContenedor, initialNotas, initialConceptoIds, reiniciar]);

  // Cuando cambia el filtro, ajustar selección al conjunto visible
  useEffect(() => {
    if (!open || paso !== "seleccion" || generacion.isPending || generacion.creada) return;
    const visibleIds = new Set(conceptosVisibles.map((c) => c.id));
    setSeleccionados((prev) => {
      const next = new Set<string>();
      prev.forEach((id) => { if (visibleIds.has(id)) next.add(id); });
      return next;
    });
  }, [open, paso, generacion.isPending, generacion.creada, conceptosVisibles]);

  const toggle = (id: string) => {
    setSeleccionados((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    const visibleIds = conceptosVisibles.map((c) => c.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => seleccionados.has(id));
    setSeleccionados((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const conceptosSeleccionados = useMemo(
    () => conceptosPendientes.filter((c) => seleccionados.has(c.id)),
    [conceptosPendientes, seleccionados],
  );

  const pendientesIva = useMemo(
    () => conceptosSeleccionados.filter(tratamientoIvaPendiente),
    [conceptosSeleccionados],
  );

  const totales = useMemo(
    () => calcularTotalesProforma(conceptosSeleccionados, tasaIva),
    [conceptosSeleccionados, tasaIva],
  );

  const handleConfirmar = async (embarqueOverride?: EmbarqueRow) => {
    try {
      // Datos cacheados no validan crédito tras un error o durante un refetch.
      // Una proforma guardada puede reintentar su PDF sin releer el crédito.
      if (!generacion.creada && !creditoDisponible) {
        throw new ProformaValidationError("No se pudo confirmar el crédito del cliente. Espera una consulta válida o vuelve a abrir el diálogo antes de generar.");
      }
      const completada = await generacion.ejecutar({
        embarque: embarqueOverride ?? embarque,
        conceptosSeleccionados, seleccionados,
        notas, diasCredito, filtroContenedor, contenedores, totales, tasaIva,
        crearProformaMutateAsync: crearProforma.mutateAsync,
        fetchClienteParaPdfCached,
      });
      if (!completada) return;
      tcRecovery.limpiar();
      onClose();
    } catch (err) {
      // Errores del RPC `crearProforma` ya muestran toast vía onError del hook;
      // este catch maneja validación FCL previa y fallos del PDF/cliente, que
      // antes se silenciaban (botón "no hacía nada"). 13.67.9.
      const message =
        err instanceof Error ? err.message : "No se pudo generar la proforma. Intenta de nuevo.";
      const isValidation = err instanceof ProformaValidationError;
      const isMutationError = err instanceof ReglaNegocioError || !isValidation
        && typeof err === "object" && err !== null
        && "name" in err && (err as { name?: string }).name === "PostgrestError";
      // v13.409.0: falta el TC del embarque → ofrecemos capturarlo inline.
      const esTc = esErrorTcRequerido(message);
      if (esTc) tcRecovery.activar();
      // El hook crearProforma ya toasteó este caso, evitamos duplicar.
      if (!isMutationError && !esTc) {
        const options = { title: "No se pudo generar la proforma", description: message,
          error: err, method: "GENERAR_PROFORMA", context: { embarqueId: embarque.id } };
        if (isValidation) notifyWarning(undefined, options);
        else notifyError(undefined, options);
      }
    }
  };

  /** Guarda el TC capturado en el embarque y reintenta la generación. */
  const handleGuardarTcYReintentar = useProformaTcReintento({
    open, embarque, guardarTc: tcRecovery.guardarTc, confirmar: handleConfirmar,
  });

  return {
    paso, setPaso,
    seleccionados, notas, diasCredito,
    setNotas,
    toggle, toggleAll,
    conceptosSeleccionados, pendientesIva, conceptosVisibles,
    contenedores,
    filtroContenedor, setFiltroContenedor,
    totales, tasaIva,
    handleConfirmar: () => handleConfirmar(),
    tcRequerido: tcRecovery.tcRequerido,
    tcSugerido: tcRecovery.tcSugerido,
    guardandoTc: tcRecovery.guardando,
    handleGuardarTcYReintentar,
    isPending: generacion.isPending,
    creada: generacion.creada,
    totalSeleccionados: seleccionados.size,
  };
}
