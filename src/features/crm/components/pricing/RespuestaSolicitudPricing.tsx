import { Button } from "@/components/ui/button";
import { useSeleccionRespuestaPricing } from "@/features/crm/hooks/useSeleccionRespuestaPricing";
import type { useTarifasRespuestaPricing } from "@/features/crm/hooks/useTarifasRespuestaPricing";
import type { OpcionPricingRow, SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import { OpcionesTarifario } from "./OpcionesTarifario";
import { OpcionesTarifarioAereo } from "./OpcionesTarifarioAereo";
import { OpcionesTarifarioTerrestre } from "./OpcionesTarifarioTerrestre";
import { TarifasRespuestaPricing } from "./TarifasRespuestaPricing";

interface Props {
  solicitud: SolicitudPricingRow;
  opciones: OpcionPricingRow[];
  tarifasRespuesta: ReturnType<typeof useTarifasRespuestaPricing>;
  puedeElegir: boolean;
  puedeCotizar: boolean;
  editable: boolean;
  tarifasRespondidas?: ReadonlySet<string>;
  onSaved: () => void;
}

function datosModoRespuesta(s: SolicitudPricingRow) {
  return {
    aereo: s.servicio === "Aéreo" ? { pol: s.pol, pod: s.pod } : undefined,
    terrestre: s.servicio === "Terrestre" ? {
      submodalidad: s.submodalidad, origen: s.origen_cp ?? s.pol,
      destino: s.destino_cp ?? s.pod, tipoUnidad: s.tipo_unidad,
    } : undefined,
  };
}

export function RespuestaSolicitudPricing({ solicitud: s, opciones, tarifasRespuesta, puedeElegir, puedeCotizar, editable, tarifasRespondidas, onSaved }: Props) {
  const tarifas = tarifasRespuesta.data ?? [];
  const { combinada, seleccionadas, transporteElegido, almacenElegido, cotizarRespuesta, cotizarCombinada } =
    useSeleccionRespuestaPricing(s, tarifas, puedeCotizar);
  const sugerencias = puedeCotizar && !combinada;
  return <>
    {s.servicio === "Aéreo" ? <OpcionesTarifarioAereo solicitud={s} puedeCotizar={sugerencias} />
      : s.servicio === "Terrestre" ? <OpcionesTarifarioTerrestre solicitud={s} puedeCotizar={sugerencias} /> : s.servicio === "Almacenaje" ? null : (
      <OpcionesTarifario solicitud={s} puedeElegir={puedeElegir && !combinada} puedeCotizar={sugerencias} tarifasRespondidas={tarifasRespondidas} />
    )}
    <TarifasRespuestaPricing solicitudId={s.id} fechaCarga={s.fecha_tentativa_carga} fechaAlmacenaje={s.almacenaje_fecha_ingreso}
      almacenaje={s.servicio === "Almacenaje"} incluyeAlmacenaje={combinada} seleccionadas={seleccionadas}
      {...datosModoRespuesta(s)} hayOpcionesViejas={opciones.length > 0}
      tarifas={tarifas} isLoading={tarifasRespuesta.isLoading} isError={tarifasRespuesta.isError} isFetching={tarifasRespuesta.isFetching}
      onSaved={onSaved} onCotizar={puedeCotizar && s.estado === "respondida" ? cotizarRespuesta : undefined} editable={editable} />
    {combinada && puedeCotizar && s.estado === "respondida" && <div className="flex justify-end">
      <Button disabled={!transporteElegido || !almacenElegido} onClick={cotizarCombinada}>Cotizar transporte + almacenaje</Button>
    </div>}
  </>;
}
