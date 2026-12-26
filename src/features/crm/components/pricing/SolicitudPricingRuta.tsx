import { useMemo } from "react";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { usePuertos } from "@/features/catalogos/hooks";
import { paisesDePuertos, puertoTrasCambioPais } from "@/features/crm/services/pricing/puertosPorPais";
import { CampoFecha, CampoLista, CampoTexto } from "./CamposPricing";
import { CampoPuerto } from "./CampoPuerto";
import { RutaAerea } from "./RutaAerea";
import { RutaTerrestre } from "./RutaTerrestre";
import type { DatosSolicitud, SetDatoSolicitud } from "./SolicitudPricingCampos";

interface Props {
  datos: DatosSolicitud;
  set: SetDatoSolicitud;
  disabled?: boolean;
  onFechaInvalidaChange?: (campo: string, invalid: boolean) => void;
}

export function SolicitudPricingRuta({ datos, set, disabled, onFechaInvalidaChange }: Props) {
  const { data: puertos = [] } = usePuertos();
  const paises = useMemo(() => paisesDePuertos(puertos), [puertos]);
  const aereo = datos.servicio === "Aéreo";
  const terrestre = datos.servicio === "Terrestre";
  const cambiarPais = (campoPais: "origen" | "destino", campoPuerto: "pol" | "pod") => (v: string | null) => {
    set(campoPais, v);
    const puerto = puertoTrasCambioPais(puertos, v, datos[campoPuerto]);
    if (puerto !== datos[campoPuerto]) set(campoPuerto, puerto);
  };
  return (
    <FormDialogSection flat title="Ruta">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {aereo ? <RutaAerea datos={datos} set={set} disabled={disabled} />
          : terrestre ? <RutaTerrestre datos={datos} set={set} paises={paises} disabled={disabled} /> : <>
            <fieldset className="col-span-full grid min-w-0 gap-3 border-b pb-3 sm:grid-cols-2">
              <legend className="mb-1 text-body-sm font-medium text-muted-foreground">Origen (país o puerto)</legend>
              <CampoLista id="pr-origen" label="País de origen" required disabled={disabled} value={datos.origen}
                opciones={paises} onChange={cambiarPais("origen", "pol")} />
              <CampoPuerto id="pr-pol" label="Puerto de origen" required disabled={disabled} pais={datos.origen} value={datos.pol}
                puertos={puertos} excluirEtiqueta={datos.pod} onChange={(v) => set("pol", v)} />
            </fieldset>
            <fieldset className="col-span-full grid min-w-0 gap-3 border-b pb-3 sm:grid-cols-2">
              <legend className="mb-1 text-body-sm font-medium text-muted-foreground">Destino (país o puerto)</legend>
              <CampoLista id="pr-destino" label="País de destino" required disabled={disabled} value={datos.destino}
                opciones={paises} onChange={cambiarPais("destino", "pod")} />
              <CampoPuerto id="pr-pod" label="Puerto de destino" required disabled={disabled} pais={datos.destino} value={datos.pod}
                puertos={puertos} excluirEtiqueta={datos.pol} onChange={(v) => set("pod", v)} />
            </fieldset>
          </>}
        <CampoFecha id="pr-carga" label="Fecha tentativa de carga" disabled={disabled} value={datos.fecha_tentativa_carga}
          onInvalidChange={onFechaInvalidaChange ? (inv) => onFechaInvalidaChange("carga", inv) : undefined}
          onChange={(v) => set("fecha_tentativa_carga", v || null)} />
        <CampoTexto id="pr-delivery" label="Entrega" disabled={disabled} value={datos.delivery} onChange={(v) => set("delivery", v || null)} />
      </div>
    </FormDialogSection>
  );
}
