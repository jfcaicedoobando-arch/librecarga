/**
 * Estado y datos derivados del tab de Facturación de un embarque.
 *
 * Extraído de `TabFacturacion.tsx` en v13.336.3 para respetar el límite
 * Power-of-10 de 200 líneas por archivo.
 */
import { useCallback, useMemo, useState } from "react";
import { useTasaIVA } from "@/features/catalogos/hooks";
import {
  useEmbarqueConceptosVenta,
  useProformasEmbarque,
  useEliminarProforma,
  useDescargarProformaPdf,
  useContenedoresEmbarque,
} from "@/features/embarques/hooks";
import { useAbrirRefacturacion } from "./useAbrirRefacturacion";
import type { RefacturarResultado } from "@/features/proformas";
import { useFocusSection } from "@/features/embarques/hooks/useFocusSection";
import { esBorradorVacio, esBorradorSinConceptos } from "@/features/embarques/components/facturacion/esBorradorVacio";
import { calcularEstadosConceptos } from "@/features/embarques/components/facturacion/estadoConceptoBadge";
import type { FiltroContenedor } from "@/features/embarques/domain/conceptosPorContenedor";
import { esConceptoElegibleProforma } from "@/features/embarques/domain/conceptoElegibleProforma";
import type { Tables } from "@/types/db";
import type { FacturaConcepto } from "@/features/embarques/components/facturacion/estadoConceptoFactura";

type EmbarqueRow = Tables<"embarques">;

export function useTabFacturacionState(embarque: EmbarqueRow, canEditProp: boolean, facturas: FacturaConcepto[] = []) {
  const embarqueCerrado = embarque.estado === "Cerrado";
  // v13.823.145 — Un embarque en Borrador todavía no está confirmado: no debe
  // poder generar ni aprobar proformas (antes la UI advertía pero lo permitía).
  const embarqueBorrador = embarque.estado === "Borrador";
  const canEdit = canEditProp && !embarqueCerrado && !embarqueBorrador && embarque.estado !== "Cancelado";
  const tasaIva = useTasaIVA();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogInitialFiltro, setDialogInitialFiltro] = useState<FiltroContenedor>("todos");
  const [dialogRefacturacion, setDialogRefacturacion] = useState<RefacturarResultado | null>(null);
  const { data: conceptos = [] } = useEmbarqueConceptosVenta(embarque.id);
  const { data: contenedores = [] } = useContenedoresEmbarque(embarque.id);
  const { data: proformas = [] } = useProformasEmbarque(embarque.id);
  const eliminarProforma = useEliminarProforma();
  const { descargar: descargarProformaPdf } = useDescargarProformaPdf();
  const [proformaAEliminar, setProformaAEliminar] = useState<{ id: string; numero: string } | null>(null);
  const { registerRef } = useFocusSection();

  // Estado visual de la factura; el criterio de reserva de abajo no cambia.
  const estadosConceptos = useMemo(
    // v13.823.366 — En Borrador no hay disponibilidad real: los conceptos se
    // presentan como "Pendiente de confirmar" (sin tocar BD).
    () => calcularEstadosConceptos(conceptos, proformas.length > 0, !embarqueBorrador, facturas, proformas),
    [conceptos, proformas, embarqueBorrador, facturas],
  );

  // R179-02: criterio único de elegibilidad (espejo del candado del RPC):
  // sólo pendientes sin vínculo a proforma. Antes se usaba
  // `estado_facturacion !== "en_proforma"`, que dejaba pasar los facturados y
  // el modal los preseleccionaba.
  const conceptosElegibles = useMemo(
    () => conceptos.filter(esConceptoElegibleProforma),
    [conceptos],
  );
  /** @deprecated Alias de `conceptosElegibles` (mismo conjunto). */
  const conceptosPendientes = conceptosElegibles;
  /** Conceptos verdaderamente huérfanos (sin proforma asignada). */
  const conceptosHuerfanos = conceptosElegibles;

  const borradorVacio = useMemo(
    () => proformas.find((p) => esBorradorVacio(p) || esBorradorSinConceptos(p, conceptos)) ?? null,
    [proformas, conceptos],
  );

  const handleDescargarProforma = async (proformaId: string) => {
    const proforma = proformas.find((p) => p.id === proformaId);
    if (!proforma) return;
    await descargarProformaPdf(proforma, { embarqueOverride: embarque });
  };

  const abrirGenerarProforma = (filtro: FiltroContenedor = "todos") => {
    // Con 0 elegibles no abrimos un modal que sólo podría preseleccionar
    // conceptos ya ocupados (R179-02).
    if (!canEdit || conceptosElegibles.length === 0) return;
    setDialogRefacturacion(null);
    setDialogInitialFiltro(filtro);
    setDialogOpen(true);
  };

  const abrirRefacturacion = useCallback((r: RefacturarResultado) => {
    setDialogInitialFiltro("todos");
    setDialogRefacturacion(r);
    setDialogOpen(true);
  }, []);
  useAbrirRefacturacion({ embarqueId: embarque.id, canEdit, conceptosElegibles, abrir: abrirRefacturacion });

  return {
    embarqueCerrado,
    embarqueBorrador,
    canEdit,
    tasaIva,
    conceptos,
    contenedores,
    proformas,
    estadosConceptos,
    conceptosElegibles,
    conceptosPendientes,
    conceptosHuerfanos,
    borradorVacio,
    eliminarProforma,
    proformaAEliminar,
    setProformaAEliminar,
    dialogOpen: canEdit && dialogOpen,
    setDialogOpen,
    dialogInitialFiltro, dialogRefacturacion,
    abrirGenerarProforma,
    handleDescargarProforma,
    registerRef,
  };
}
