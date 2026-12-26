import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { CampoTexto } from "./CamposPricing";
import { CamposAlmacenaje } from "./CamposAlmacenaje";
import { SolicitudPricingGenerales } from "./SolicitudPricingGenerales";
import { SolicitudPricingCarga } from "./SolicitudPricingCarga";
import { SolicitudPricingRuta } from "./SolicitudPricingRuta";
import type { SolicitudPricingInsert } from "@/features/crm/services/pricing/tiposPricing";

/** Campos que llena el solicitante (formato de Sheets de Pricing). */
export type DatosSolicitud = Omit<SolicitudPricingInsert, "folio" | "organization_id" | "oportunidad_id">;
export type SetDatoSolicitud = <K extends keyof DatosSolicitud>(campo: K, valor: DatosSolicitud[K]) => void;

interface Props {
  datos: DatosSolicitud;
  set: SetDatoSolicitud;
  disabled?: boolean;
  onFechaInvalidaChange?: (campo: string, invalid: boolean) => void;
}

export function SolicitudPricingCampos({ datos, set, disabled, onFechaInvalidaChange }: Props) {
  const almacenaje = datos.servicio === "Almacenaje";
  return (
    <>
      <SolicitudPricingGenerales datos={datos} set={set} disabled={disabled} onFechaInvalidaChange={onFechaInvalidaChange} />
      <SolicitudPricingCarga datos={datos} set={set} disabled={disabled} />
      {!almacenaje && <SolicitudPricingRuta datos={datos} set={set} disabled={disabled} onFechaInvalidaChange={onFechaInvalidaChange} />}
      {(almacenaje || datos.incluye_almacenaje) && <CamposAlmacenaje datos={datos} set={set} disabled={disabled} onFechaInvalidaChange={onFechaInvalidaChange} />}
      <FormDialogSection cols={1}>
        <CampoTexto id="pr-notas" label="Notas importantes" disabled={disabled} value={datos.notas} onChange={(v) => set("notas", v || null)} />
      </FormDialogSection>
    </>
  );
}
