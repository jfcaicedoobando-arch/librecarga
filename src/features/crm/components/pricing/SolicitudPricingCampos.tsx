/**
 * Campos que llena el solicitante (formato de Sheets de Pricing).
 */
import { errorPesoSolicitud } from "@/lib/medidas/pesoSolicitud";
import { useMemo } from "react";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { usePuertos, useTiposContenedor } from "@/features/catalogos/hooks";
import { useUsuariosOrgCrm } from "@/features/crm/hooks/usePricingCrm";
import { paisesDePuertos, puertoTrasCambioPais } from "@/features/crm/services/pricing/puertosPorPais";
import { CampoPuerto } from "./CampoPuerto";
import {
  SERVICIOS_PRICING, type SolicitudPricingInsert,
  aNumero, unidadesMedidaCaptura,
} from "@/features/crm/services/pricing/tiposPricing";
import { MODALIDADES_NEGOCIO, incotermsDe, submodalidadesDe } from "@/features/crm/services/pricing/modoPricing";
import { CampoLista, CampoSiNo, CampoTexto } from "./CamposPricing";
import { CamposCargaDetalle } from "./CamposCargaDetalle";
import { CamposMedidasAereo } from "./CamposMedidasAereo";
import { RutaAerea } from "./RutaAerea";
import { CamposBanderasAereo } from "./CamposBanderasAereo";
import { CamposTerrestre } from "./CamposTerrestre";
import { RutaTerrestre } from "./RutaTerrestre";
import { TERRESTRE_VACIO } from "@/features/crm/services/pricing/terrestrePricing";
import { TIPOS } from "@/constants/wizardConstants";
import { SECTORES } from "@/constants/cotizacionMercancia";

export type DatosSolicitud = Omit<SolicitudPricingInsert, "folio" | "organization_id" | "oportunidad_id">;

interface Props {
  datos: DatosSolicitud;
  set: <K extends keyof DatosSolicitud>(campo: K, valor: DatosSolicitud[K]) => void;
  disabled?: boolean;
}


export function SolicitudPricingCampos({ datos, set, disabled }: Props) {
  const { data: usuarios = [] } = useUsuariosOrgCrm();
  const { data: catalogo = [] } = usePuertos();
  const { data: tiposContenedor = [] } = useTiposContenedor();
  const opcionesContenedor = useMemo(
    () => tiposContenedor.map((t) => ({ value: t.name, label: t.name })),
    [tiposContenedor],
  );
  const puertos = catalogo;
  const paises = useMemo(() => paisesDePuertos(puertos), [puertos]);
  type CampoTexto = { [K in keyof DatosSolicitud]-?: string | null extends DatosSolicitud[K] ? K : never }[keyof DatosSolicitud];
  const txt = (campo: CampoTexto) => (v: string) => set(campo, v || null);
  const d = { disabled };
  /** Cambio de país: limpia el puerto de ese extremo si ya no pertenece al país. */
  const cambiarPais = (campoPais: "origen" | "destino", campoPuerto: "pol" | "pod") => (v: string | null) => {
    set(campoPais, v);
    const puerto = puertoTrasCambioPais(puertos, v, datos[campoPuerto]);
    if (puerto !== datos[campoPuerto]) set(campoPuerto, puerto);
  };
  /** Cambio de modo: limpia submodalidad e Incoterm que ya no aplican. */
  const cambiarModo = (v: string | null) => {
    set("servicio", v);
    if (!submodalidadesDe(v).includes(datos.submodalidad ?? "")) set("submodalidad", null);
    if (datos.incoterm && !incotermsDe(v).includes(datos.incoterm)) set("incoterm", null);
    if (v !== "Aéreo") { set("baterias_litio", null); set("known_shipper", null); set("tipo_aeronave", null); }
    if (v !== "Terrestre") for (const k of Object.keys(TERRESTRE_VACIO) as (keyof typeof TERRESTRE_VACIO)[]) set(k, null);
  };
  const aereo = datos.servicio === "Aéreo";
  const terrestre = datos.servicio === "Terrestre";
  const esFcl = datos.submodalidad === "FCL";
  const requiereContenedor = esFcl || datos.submodalidad === "Arrastre";
  return (
    <>
      <FormDialogSection title="Datos generales">
        <CampoLista id="pr-solicitante" label="Solicitante" required {...d} value={datos.solicitante_id}
          opciones={usuarios.map((u) => ({ value: u.user_id, label: u.nombre }))}
          onChange={(v) => v && set("solicitante_id", v)} />
        <CampoTexto id="pr-fecha" label="Fecha" type="date" required {...d} value={datos.fecha} onChange={(v) => set("fecha", v)} />
        <CampoTexto id="pr-cliente" label="Cliente" required {...d} value={datos.cliente} onChange={txt("cliente")} />
        <CampoLista id="pr-servicio" label="Modo de transporte" required {...d} value={datos.servicio}
          opciones={SERVICIOS_PRICING} onChange={cambiarModo} />
        {submodalidadesDe(datos.servicio).length > 0 && (
          <CampoLista id="pr-submodalidad" label="Submodalidad" required {...d} value={datos.submodalidad ?? null}
            opciones={submodalidadesDe(datos.servicio)} onChange={(v) => set("submodalidad", v)} />
        )}
        <CampoLista id="pr-modalidad-negocio" label="Tipo de negocio" {...d} value={datos.modalidad_negocio ?? null}
          opciones={MODALIDADES_NEGOCIO} onChange={(v) => set("modalidad_negocio", v)} />
        <CampoLista id="pr-incoterm" label="Incoterm" required {...d} value={datos.incoterm}
          opciones={incotermsDe(datos.servicio)} onChange={(v) => set("incoterm", v)} />
        <CampoLista id="pr-tipo-operacion" label="Tipo de operación" required {...d} value={datos.tipo_operacion ?? null}
          opciones={TIPOS} onChange={(v) => set("tipo_operacion", v)} />
        <CampoLista id="pr-sector" label="Sector económico" required {...d} value={datos.sector_economico ?? null}
          opciones={SECTORES} onChange={(v) => set("sector_economico", v)} />
      </FormDialogSection>
      <FormDialogSection title="Carga">
        <CampoSiNo id="pr-imo" label="IMO" required {...d} value={datos.imo} onChange={(v) => set("imo", v)} />
        <CampoTexto id="pr-commodity" label="Mercancía" required {...d} value={datos.commodity} onChange={txt("commodity")} />
        <CampoLista id="pr-type" label="Tipo de contenedor" required={requiereContenedor} {...d} value={datos.tipo_carga}
          opciones={opcionesContenedor} onChange={(v) => set("tipo_carga", v)} />
        {!aereo && (
          <CampoTexto id="pr-qty" label="Cantidad" type="number" required {...d} value={datos.cantidad}
            onChange={(v) => { const n = aNumero(v); set("cantidad", n != null && n > 0 ? Math.trunc(n) : null); }} />
        )}
        <CampoSiNo id="pr-estibable" label="Estibable" required={!esFcl} {...d} value={datos.estibable} onChange={(v) => set("estibable", v)} />
        <CampoTexto id="pr-peso" label="Peso" required {...d} error={errorPesoSolicitud(datos.peso)} value={datos.peso} onChange={txt("peso")} />
        <CampoLista id="pr-unidad-medida" label="Unidad de medida" required {...d} value={datos.unidad_medida}
          opciones={unidadesMedidaCaptura(datos.unidad_medida)} onChange={(v) => set("unidad_medida", v)} />
        {aereo ? <CamposMedidasAereo datos={datos} set={set} disabled={disabled} />
          : <CampoTexto id="pr-dim" label="Dimensiones" required={!esFcl} {...d} value={datos.dimensiones} onChange={txt("dimensiones")} />}
        {aereo && <CamposBanderasAereo datos={datos} set={set} disabled={disabled} />}
        {terrestre && <CamposTerrestre datos={datos} set={set} disabled={disabled} />}
        <CamposCargaDetalle datos={datos} set={set} disabled={disabled} />
      </FormDialogSection>
      <FormDialogSection title="Ruta">
        {aereo ? <RutaAerea datos={datos} set={set} disabled={disabled} />
          : terrestre ? <RutaTerrestre datos={datos} set={set} paises={paises} disabled={disabled} /> : (<>
        <fieldset className="col-span-full grid min-w-0 gap-3 rounded-md border p-3 sm:grid-cols-2">
          <legend className="px-1 text-body-sm font-medium">Origen (país o puerto)</legend>
          <CampoLista id="pr-origen" label="País de origen" required {...d} value={datos.origen}
            opciones={paises} onChange={cambiarPais("origen", "pol")} />
          <CampoPuerto id="pr-pol" label="Puerto de origen" required {...d} pais={datos.origen} value={datos.pol}
            puertos={puertos} excluirEtiqueta={datos.pod} onChange={(v) => set("pol", v)} />
        </fieldset>
        <fieldset className="col-span-full grid min-w-0 gap-3 rounded-md border p-3 sm:grid-cols-2">
          <legend className="px-1 text-body-sm font-medium">Destino (país o puerto)</legend>
          <CampoLista id="pr-destino" label="País de destino" required {...d} value={datos.destino}
            opciones={paises} onChange={cambiarPais("destino", "pod")} />
          <CampoPuerto id="pr-pod" label="Puerto de destino" required {...d} pais={datos.destino} value={datos.pod}
            puertos={puertos} excluirEtiqueta={datos.pol} onChange={(v) => set("pod", v)} />
        </fieldset>
        </>)}
        <CampoTexto id="pr-carga" label="Fecha tentativa de carga" type="date" {...d} value={datos.fecha_tentativa_carga}
          onChange={txt("fecha_tentativa_carga")} />
        <CampoTexto id="pr-delivery" label="Entrega" {...d} value={datos.delivery} onChange={txt("delivery")} />
      </FormDialogSection>
      <FormDialogSection cols={1}>
        <CampoTexto id="pr-notas" label="Notas importantes" {...d} value={datos.notas} onChange={txt("notas")} />
      </FormDialogSection>
    </>
  );
}
