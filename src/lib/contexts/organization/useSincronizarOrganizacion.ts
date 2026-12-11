import { useEffect } from "react";
import { EVENTO_ORGANIZACION_CAMBIO } from "@/lib/auth/organizacionEsperada";
import { notifyError } from "@/lib/ui/appFeedback";
import { getSuperAdminOrg } from "@/services/organization";

const CANAL = "lc:organizacion-confirmada";

/** La señal nunca transporta la empresa elegida. Sólo la selección del servidor tiene autoridad. */
export function anunciarCambioOrganizacion() {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const canal = new BroadcastChannel(CANAL);
    canal.postMessage("revalidar");
    canal.close();
  } catch { /* La recuperación de foco también revalida. */ }
}

export function useSincronizarOrganizacion(
  activa: string | null, ocupado: boolean, alCambiar: (id: null) => void,
) {
  useEffect(() => {
    if (!activa || ocupado) return;
    let secuencia = 0;
    const descartar = () => {
      secuencia++;
      alCambiar(null);
      notifyError(undefined, {
        title: "Vuelve a seleccionar la organización",
        description: "La empresa activa cambió en otra sesión o no se pudo confirmar.",
      });
    };
    const comprobar = async () => {
      const turno = ++secuencia;
      const id = await getSuperAdminOrg().catch(() => undefined);
      if (turno === secuencia && id !== activa) descartar();
    };
    let canal: BroadcastChannel | undefined;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        canal = new BroadcastChannel(CANAL);
        canal.onmessage = () => void comprobar();
      }
    } catch { /* Navegadores sin canal compartido conservan el control al volver. */ }
    window.addEventListener("focus", comprobar);
    window.addEventListener(EVENTO_ORGANIZACION_CAMBIO, descartar);
    return () => {
      secuencia++;
      canal?.close();
      window.removeEventListener("focus", comprobar);
      window.removeEventListener(EVENTO_ORGANIZACION_CAMBIO, descartar);
    };
  }, [activa, ocupado, alCambiar]);
}
