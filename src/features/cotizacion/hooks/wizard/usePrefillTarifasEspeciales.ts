import type { useCotizacionWizardForm } from "@/features/cotizacion/hooks";
import { usePrefillTarifaAerea } from "./usePrefillTarifaAerea";
import { usePrefillAlmacenaje } from "./usePrefillAlmacenaje";

type Wizard = Pick<ReturnType<typeof useCotizacionWizardForm>, "form" | "cotizacionId" | "setCostosInternos">;

export function usePrefillTarifasEspeciales(
  wizard: Wizard, organizationId: string | null, params: URLSearchParams, bloqueado: boolean,
) {
  const solicitudId = params.get("solicitud");
  const tarifaAerea = params.get("tarifaAerea");
  const tarifaAlmacenaje = params.get("tarifaAlmacenaje");
  const habilitado = !wizard.cotizacionId && !bloqueado;
  const aerea = usePrefillTarifaAerea(wizard.form, organizationId, tarifaAerea, solicitudId,
    habilitado && Boolean(tarifaAerea));
  const almacenaje = usePrefillAlmacenaje({
    form: wizard.form, organizationId, tarifaId: tarifaAlmacenaje, solicitudId,
    enabled: habilitado && Boolean(tarifaAlmacenaje), setCostos: wizard.setCostosInternos,
  });
  return aerea ?? almacenaje;
}
