import { useNavigate } from "react-router";
import { notifyInfo } from "@/lib/ui/appFeedback";
import { crmToast } from "@/features/crm/lib/crmToast";
import { mapModoCrmACotizacion } from "@/features/crm/domain/modoCotizacion";
import { useEliminarOportunidad } from "./useOportunidades";
import { useCrearCotizacionDesdeOportunidad } from "./useCrearCotizacionDesdeOportunidad";
// Import directo (no por el barrel) para no acoplar los tests del hook.
import { useCrmProspectoOportunidad } from "./useCrmProspectoOportunidad";

/** CRM-COT-01: motivo visible cuando la oportunidad no puede cotizarse. */
export const MOTIVO_NO_COTIZABLE =
  "Sólo se puede cotizar una oportunidad abierta con cliente o con un prospecto calificado del CRM.";

interface EtapaLite {
  id: string;
  nombre: string;
  tipo: string;
  probabilidad_default?: number | null;
}

interface OpLite {
  id: string;
  cliente_id?: string | null;
  cliente_nombre?: string | null;
  origen?: string | null;
  destino?: string | null;
  /** Etapa 4 · identidad canónica del puerto (sólo viaja en Marítimo). */
  puerto_origen_id?: string | null;
  puerto_destino_id?: string | null;
  etapa_id: string;
  modo: string;
}

/** Candado: sólo se cotiza cuando la oportunidad está en "En cotización". */
export const MOTIVO_NO_EN_COTIZACION =
  'Mueve la oportunidad a la etapa "En cotización" del pipeline para poder cotizar.';

function esEtapaEnCotizacion(etapas: EtapaLite[], etapaId: string): boolean {
  const e = etapas.find((x) => x.id === etapaId);
  return Boolean(e && e.tipo === "abierta" && /en cotizaci/i.test(e.nombre));
}

function findCotizandoEtapa(etapas: EtapaLite[]): EtapaLite | undefined {
  return etapas.find((e) => /cotizando|cotizaci/i.test(e.nombre) && e.tipo === "abierta");
}

export function useOportunidadDetalleActions(op: OpLite, etapas: EtapaLite[]) {
  const navigate = useNavigate();
  const eliminar = useEliminarOportunidad();
  const crearCot = useCrearCotizacionDesdeOportunidad();
  // CRM-COT-01: sin cliente todavía se puede cotizar si la oportunidad es un
  // prospecto elegible; en ese caso se abre el cotizador ya precargado, sin
  // insertar borradores ni dar de alta al cliente.
  const tieneCliente = Boolean(op.cliente_id);
  const { data: prospecto, isLoading: prospectoLoading } = useCrmProspectoOportunidad(
    op.id,
    !tieneCliente,
  );
  const puedeCotizarProspecto = !tieneCliente && Boolean(prospecto);

  const handleEliminar = async () => {
    try {
      await eliminar.mutateAsync(op.id);
      crmToast.success("Oportunidad eliminada");
      navigate("/crm/oportunidades");
    } catch {
      // useEliminarOportunidad ya notifica el error en onError.
      return false;
    }
  };

  const enCotizacion = esEtapaEnCotizacion(etapas, op.etapa_id);

  const crearCotizacion = async () => {
    if (!enCotizacion) return;
    if (!tieneCliente) {
      if (!puedeCotizarProspecto) return;
      // Se abre el wizard existente con el prospecto/oportunidad precargados.
      navigate(`/cotizaciones/nueva?oportunidad=${op.id}`);
      return;
    }
    if (!mapModoCrmACotizacion(op.modo)) {
      notifyInfo(undefined, {
        title: "Selecciona el modo de transporte",
        description: "La oportunidad no tiene un modo válido; elígelo en el Paso 1 para continuar con la cotización.",
      });
      navigate(`/cotizaciones/nueva?oportunidad=${op.id}`);
      return;
    }
    try {
      const cotizandoEtapa = findCotizandoEtapa(etapas);
      const result = await crearCot.mutateAsync({
        oportunidad: {
          id: op.id,
          cliente_id: op.cliente_id ?? null,
          cliente_nombre: op.cliente_nombre ?? null,
          origen: op.origen ?? null,
          destino: op.destino ?? null,
          puerto_origen_id: op.puerto_origen_id ?? null,
          puerto_destino_id: op.puerto_destino_id ?? null,
          etapa_id: op.etapa_id,
          modo: op.modo,
        },
        etapaCotizandoId: cotizandoEtapa?.id,
        etapaCotizandoProbabilidad: cotizandoEtapa?.probabilidad_default ?? 0,
      });
      if (result.avisoEtapa) {
        // v13.823.83: un único toast informativo con la advertencia de etapa;
        // antes el hook también emitía un success, generando un aviso duplicado.
        notifyInfo(undefined, {
          title: `Cotización creada · ${result.folio}`,
          description: `La etapa de la oportunidad no se pudo actualizar: ${result.avisoEtapa}. Muévela manualmente.`,
          method: "CRM_COTIZACION_ETAPA_PARCIAL", showDetails: true,
          context: { folio: result.folio, avisoEtapa: result.avisoEtapa },
          duration: 5000,
        });
      } else {
        crmToast.success(`Cotización creada · ${result.folio}`);
      }
      navigate(`/cotizaciones/${result.id}/editar`);
    } catch {
      // useCrearCotizacionDesdeOportunidad ya notifica el error en onError;
      // su reintento idempotente vive en el hook, no aquí.
    }
  };

  return {
    handleEliminar,
    eliminando: eliminar.isPending,
    crearCotizacion,
    crearCotPending: crearCot.isPending || (!tieneCliente && prospectoLoading),
    puedeCotizar: enCotizacion && (tieneCliente || puedeCotizarProspecto),
    motivoNoCotizar: !enCotizacion
      ? MOTIVO_NO_EN_COTIZACION
      : tieneCliente || puedeCotizarProspecto ? undefined : MOTIVO_NO_COTIZABLE,
  };
}
