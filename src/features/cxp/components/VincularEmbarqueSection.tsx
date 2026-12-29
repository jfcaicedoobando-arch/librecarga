/**
 * Sección del diálogo "Capturar factura de proveedor": permite vincular la
 * factura a uno o varios conceptos_costo pendientes del proveedor seleccionado.
 *
 * Modelo de selección: por concepto (cada uno trae su embarque). Se agrupa
 * visualmente por expediente. Al marcar un concepto se pre-llena el monto
 * con el del concepto_costo; el usuario puede editarlo.
 */
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { VincularEmbarqueHeader } from "./VincularEmbarqueHeader";
import { useConceptosCostoAbiertos, type ConceptoCostoAbierto } from "@/features/cxp/hooks";
import type { SugerenciaVinculo } from "@/features/compras";
import { SugerirEmbarqueBlock } from "./SugerirEmbarqueBlock";
import type { EmbarqueSeleccionado } from "@/features/cxp/types";
import { TopeVinculacionBar } from "./TopeVinculacionBar";
import type { ResultadoTopeVinculacion } from "@/features/cxp/utils/topeVinculacion";


import { VincularFiltroToolbar } from "./VincularFiltroToolbar";
import { VincularGruposSplit } from "./VincularGruposSplit";
import {
  agruparPorEmbarque,
  calcularPuedeSugerir,
  ejecutarSugerencia,
  filtrarGrupos,
} from "./vincularEmbarqueHelpers";

import type { SeleccionLinea } from "@/features/cxp/types";
import { useTcDofPorFecha } from "@/features/catalogos/hooks/useTcDofPorFecha";
import { avisoMonedasVinculo, type TcPivote } from "@/features/cxp/utils/vinculoMoneda";


interface Props {
  proveedorId: string;
  proveedorNombre: string;
  organizationId: string | null;
  /** Map conceptoCostoId → {monto} (solo presentes los marcados). */
  seleccion: Record<string, SeleccionLinea>;
  onToggle: (concepto: ConceptoCostoAbierto, checked: boolean, montoBase?: number) => void;
  onChangeMonto: (conceptoId: string, monto: number) => void;
  /** Aplica de golpe una lista de sugerencias del motor de matching. */
  onAplicarSugerencias?: (sugs: ReadonlyArray<{
    conceptoId: string; concepto: string; monto: number; embarque_id: string;
  }>) => void;
  facturaDescripcion?: string;
  facturaMonto?: number;
  facturaMoneda?: string;
  embarqueAdHoc: EmbarqueSeleccionado | null;
  onEmbarqueAdHoc: (sel: EmbarqueSeleccionado | null) => void;
  /** Tope: lo asignado no puede exceder el subtotal de la factura. */
  tope: ResultadoTopeVinculacion;
  /** v13.510.0 — Embarque que originó el documento del buzón (se prioriza). */
  embarqueIdPrioritario?: string | null;
  expedientePrioritario?: string | null;
  /** Fecha de emisión de la factura: define el T/C DOF de conversión. */
  fechaEmision?: string | null;
}


export function VincularEmbarqueSection({
  proveedorId, proveedorNombre, organizationId, seleccion, onToggle, onChangeMonto,
  onAplicarSugerencias, facturaDescripcion, facturaMonto, facturaMoneda,
  embarqueAdHoc, onEmbarqueAdHoc, tope,
  embarqueIdPrioritario, expedientePrioritario, fechaEmision,
}: Props) {
  const { data, isLoading, isError, isFetching, refetch } = useConceptosCostoAbiertos(proveedorId, organizationId);
  // Conciliación multi-moneda: el T/C DOF de la fecha de emisión convierte los
  // costos cotizados en otra moneda a la moneda de la factura.
  const { data: tcDof } = useTcDofPorFecha(fechaEmision ?? null, !!fechaEmision, "fiscal");
  const tc: TcPivote | null = tcDof
    ? { usdMxn: tcDof.usdMxn, eurMxn: tcDof.eurMxn }
    : null;
  const errorMoneda = (data ?? []).filter((c) => seleccion[c.id])
    .map((c) => avisoMonedasVinculo(c.moneda, facturaMoneda ?? "MXN")).find(Boolean);
  const grupos = useMemo(() => agruparPorEmbarque(data ?? []), [data]);
  const [ultimaSugerencia, setUltimaSugerencia] = useState<SugerenciaVinculo[] | null>(null);
  const [filtro, setFiltro] = useState<string>("");
  const [soloMarcados, setSoloMarcados] = useState<boolean>(false);

  const gruposFiltrados = useMemo(
    () => filtrarGrupos(grupos, { texto: filtro, soloMarcados, seleccion }),
    [grupos, filtro, soloMarcados, seleccion],
  );
  const totalConceptos = useMemo(
    () => grupos.reduce((n, g) => n + g.items.length, 0),
    [grupos],
  );
  const conceptosVisibles = useMemo(
    () => gruposFiltrados.reduce((n, g) => n + g.items.length, 0),
    [gruposFiltrados],
  );
  

  const puedeSugerir = calcularPuedeSugerir({
    onAplicar: onAplicarSugerencias,
    descripcion: facturaDescripcion,
    monto: facturaMonto,
    moneda: facturaMoneda,
    totalCandidatos: totalConceptos,
  });

  const handleSugerir = () => {
    if (!onAplicarSugerencias || !data) return;
    ejecutarSugerencia({
      data,
      descripcion: facturaDescripcion ?? "",
      monto: facturaMonto ?? 0,
      moneda: facturaMoneda ?? "",
      onAplicar: onAplicarSugerencias,
      setUltima: setUltimaSugerencia,
    });
  };

  if (!proveedorId) return null;
  if (isLoading) {
    return (
      <div className="rounded-lg border bg-muted/30 px-4 py-3 flex items-center gap-2 text-body text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Buscando costos pendientes de este proveedor…
      </div>
    );
  }
  if (isError) {
    return (
      <div className="space-y-3">
        <ErrorStateInline
          title="No se pudieron consultar los costos pendientes"
          message="Vuelve a consultar los costos o vincula un embarque manualmente."
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
        <SugerirEmbarqueBlock
          soloBusqueda
          proveedorId={proveedorId}
          proveedorNombre={proveedorNombre}
          organizationId={organizationId}
          seleccionado={embarqueAdHoc}
          onSeleccionar={onEmbarqueAdHoc}
        />
      </div>
    );
  }
  if (grupos.length === 0) {
    return (
      <SugerirEmbarqueBlock
        proveedorId={proveedorId}
        proveedorNombre={proveedorNombre}
        organizationId={organizationId}
        seleccionado={embarqueAdHoc}
        onSeleccionar={onEmbarqueAdHoc}
      />
    );
  }

  return (
    <div className="space-y-3">
      <VincularEmbarqueHeader
        totalEmbarques={grupos.length}
        puedeSugerir={puedeSugerir}
        onSugerir={handleSugerir}
        totalUltimaSugerencia={ultimaSugerencia?.length ?? 0}
      />


      <VincularFiltroToolbar
        filtro={filtro}
        onFiltro={setFiltro}
        soloMarcados={soloMarcados}
        onSoloMarcados={setSoloMarcados}
        visibles={conceptosVisibles}
        total={totalConceptos}
      />

      <div className="space-y-3 max-h-72 overflow-y-auto overscroll-contain rounded-lg border p-2 bg-background">
        <VincularGruposSplit
          grupos={gruposFiltrados}
          seleccion={seleccion}
          onToggle={onToggle}
          onChangeMonto={onChangeMonto}
          embarqueIdPrioritario={embarqueIdPrioritario}
          expedientePrioritario={expedientePrioritario}
          facturaMoneda={facturaMoneda ?? "MXN"}
          tc={tc}
          tcFecha={tcDof?.fecha ?? null}
        />
      </div>

      <TopeVinculacionBar
        resultado={tope}
        errorMoneda={errorMoneda}
        subtotal={facturaMonto ?? 0}
        moneda={facturaMoneda ?? "MXN"}
      />

    </div>
  );
}
