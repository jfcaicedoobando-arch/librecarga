import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { useUsuariosOrgCrm } from "@/features/crm/hooks/usePricingCrm";
import { incotermsDe, MODALIDADES_NEGOCIO, submodalidadesDe } from "@/features/crm/services/pricing/modoPricing";
import { SERVICIOS_PRICING } from "@/features/crm/services/pricing/tiposPricing";
import { TERRESTRE_VACIO } from "@/features/crm/services/pricing/terrestrePricing";
import { TIPOS } from "@/constants/wizardConstants";
import { SECTORES } from "@/constants/cotizacionMercancia";
import { CampoFecha, CampoLista, CampoSiNo, CampoTexto } from "./CamposPricing";
import type { DatosSolicitud, SetDatoSolicitud } from "./SolicitudPricingCampos";

interface Props {
  datos: DatosSolicitud;
  set: SetDatoSolicitud;
  disabled?: boolean;
  onFechaInvalidaChange?: (campo: string, invalid: boolean) => void;
}

export function SolicitudPricingGenerales({ datos, set, disabled, onFechaInvalidaChange }: Props) {
  const { data: usuarios = [] } = useUsuariosOrgCrm();
  const almacenaje = datos.servicio === "Almacenaje";
  const cambiarModo = (v: string | null) => {
    set("servicio", v);
    if (!submodalidadesDe(v).includes(datos.submodalidad ?? "")) set("submodalidad", null);
    if (datos.incoterm && !incotermsDe(v).includes(datos.incoterm)) set("incoterm", null);
    if (v !== "Aéreo") { set("baterias_litio", null); set("known_shipper", null); set("tipo_aeronave", null); }
    if (v !== "Terrestre") for (const k of Object.keys(TERRESTRE_VACIO) as (keyof typeof TERRESTRE_VACIO)[]) set(k, null);
    if (v === "Almacenaje") {
      set("incoterm", null); set("tipo_operacion", null); set("submodalidad", null);
      set("origen", null); set("pol", null); set("destino", null); set("pod", null);
    }
  };
  return (
    <FormDialogSection title="Datos generales">
      <CampoLista id="pr-solicitante" label="Solicitante" required disabled={disabled} value={datos.solicitante_id}
        opciones={usuarios.map((u) => ({ value: u.user_id, label: u.nombre }))} onChange={(v) => v && set("solicitante_id", v)} />
      <CampoFecha id="pr-fecha" label="Fecha" required disabled={disabled} value={datos.fecha}
        onInvalidChange={onFechaInvalidaChange ? (inv) => onFechaInvalidaChange("fecha", inv) : undefined}
        onChange={(v) => set("fecha", v)} />
      <CampoTexto id="pr-cliente" label="Cliente" required disabled={disabled} value={datos.cliente} onChange={(v) => set("cliente", v || null)} />
      <CampoLista id="pr-servicio" label="Servicio" required disabled={disabled} value={datos.servicio}
        opciones={SERVICIOS_PRICING} onChange={cambiarModo} />
      {submodalidadesDe(datos.servicio).length > 0 && <CampoLista id="pr-submodalidad" label="Submodalidad" required disabled={disabled}
        value={datos.submodalidad ?? null} opciones={submodalidadesDe(datos.servicio)} onChange={(v) => set("submodalidad", v)} />}
      <CampoLista id="pr-modalidad-negocio" label="Tipo de negocio" disabled={disabled} value={datos.modalidad_negocio ?? null}
        opciones={MODALIDADES_NEGOCIO} onChange={(v) => set("modalidad_negocio", v)} />
      {!almacenaje && <>
        <CampoLista id="pr-incoterm" label="Incoterm" required disabled={disabled} value={datos.incoterm}
          opciones={incotermsDe(datos.servicio)} onChange={(v) => set("incoterm", v)} />
        <CampoLista id="pr-tipo-operacion" label="Tipo de operación" required disabled={disabled} value={datos.tipo_operacion ?? null}
          opciones={TIPOS} onChange={(v) => set("tipo_operacion", v)} />
      </>}
      <CampoLista id="pr-sector" label="Sector económico" required disabled={disabled} value={datos.sector_economico ?? null}
        opciones={SECTORES} onChange={(v) => set("sector_economico", v)} />
      {!almacenaje && <CampoSiNo id="pr-incluye-almacenaje" label="Agregar almacenaje" required disabled={disabled}
        value={datos.incluye_almacenaje} onChange={(v) => set("incluye_almacenaje", v ?? false)} />}
    </FormDialogSection>
  );
}
