import { useEffect } from "react";
import { useAuth } from "@/lib/contexts/AuthContext";
import { precargarRutasFrecuentes } from "./appRoutes.lazy";

const ROLES_PORTAL_EXTERNO = new Set(["cliente", "agente_carga", "broker"]);

/** Prepara las páginas de uso frecuente cuando la sesión y el perfil están listos. */
export function PrecargaRutasFrecuentes() {
  const { user, loading, effectiveRole } = useAuth();

  useEffect(() => {
    if (!user || loading || !effectiveRole || ROLES_PORTAL_EXTERNO.has(effectiveRole)) return;

    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(precargarRutasFrecuentes);
      return () => {
        if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(handle);
      };
    }

    const timeout = setTimeout(precargarRutasFrecuentes, 1500);
    return () => clearTimeout(timeout);
  }, [user, loading, effectiveRole]);

  return null;
}
