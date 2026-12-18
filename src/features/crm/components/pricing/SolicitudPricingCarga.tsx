import { useMemo } from "react";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import { errorPesoSolicitud } from "@/lib/medidas/pesoSolicitud";
import { aNumero, unidadesMedidaCaptura } from "@/features/crm/services/pricing/tiposPricing";
import { CampoLista, CampoSiNo, CampoTexto } from "./CamposPricing";
import { CamposCargaDetalle } from "./CamposCargaDetalle";
import { CamposMedidasAereo } from "./CamposMedidasAereo";
import { CamposBanderasAereo } from "./CamposBanderasAereo";
import { CamposTerrestre } from "./CamposTerrestre";
import type { DatosSolicitud, SetDatoSolicitud } from "./SolicitudPricingCampos";

interface Props { datos: DatosSolicitud; set: SetDatoSolicitud; disabled?: boolean }

export function SolicitudPricingCarga({ datos, set, disabled }: Props) {
  const { data: tiposContenedor = [] } = useTiposContenedor();
  const opcionesContenedor = useMemo(() => tiposContenedor.map((t) => ({ value: t.name, label: t.name })), [tiposContenedor]);
  const aereo = datos.servicio === "Aéreo";
  const terrestre = datos.servicio === "Terrestre";
  const esFcl = datos.submodalidad === "FCL";
  const requiereContenedor = esFcl || datos.submodalidad === "Arrastre";
  return (
    <FormDialogSection title="Carga">
      <CampoSiNo id="pr-imo" label="IMO" required disabled={disabled} value={datos.imo} onChange={(v) => set("imo", v)} />
      <CampoTexto id="pr-commodity" label="Mercancía" required disabled={disabled} value={datos.commodity} onChange={(v) => set("commodity", v || null)} />
      <CampoLista id="pr-type" label="Tipo de contenedor" required={requiereContenedor} disabled={disabled} value={datos.tipo_carga}
        opciones={opcionesContenedor} onChange={(v) => set("tipo_carga", v)} />
      {!aereo && <CampoTexto id="pr-qty" label="Cantidad" type="number" required disabled={disabled} value={datos.cantidad}
        onChange={(v) => { const n = aNumero(v); set("cantidad", n != null && n > 0 ? Math.trunc(n) : null); }} />}
      <CampoSiNo id="pr-estibable" label="Estibable" required={!esFcl} disabled={disabled} value={datos.estibable} onChange={(v) => set("estibable", v)} />
      <CampoTexto id="pr-peso" label="Peso" required disabled={disabled} error={errorPesoSolicitud(datos.peso)} value={datos.peso}
        onChange={(v) => set("peso", v || null)} />
      <CampoLista id="pr-unidad-medida" label="Unidad de medida" required disabled={disabled} value={datos.unidad_medida}
        opciones={unidadesMedidaCaptura(datos.unidad_medida)} onChange={(v) => set("unidad_medida", v)} />
      {aereo ? <CamposMedidasAereo datos={datos} set={set} disabled={disabled} />
        : <CampoTexto id="pr-dim" label="Dimensiones" required={!esFcl} disabled={disabled} value={datos.dimensiones} onChange={(v) => set("dimensiones", v || null)} />}
      {aereo && <CamposBanderasAereo datos={datos} set={set} disabled={disabled} />}
      {terrestre && <CamposTerrestre datos={datos} set={set} disabled={disabled} />}
      <CamposCargaDetalle datos={datos} set={set} disabled={disabled} />
    </FormDialogSection>
  );
}
