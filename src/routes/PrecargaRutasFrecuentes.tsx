import { useEffect } from "react";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { useAuth } from "@/lib/contexts/AuthContext";
import { precargarRutasFrecuentes } from "./appRoutes.lazy";

const ROLES_PORTAL_EXTERNO = new Set(["cliente", "agente_carga", "broker"]);

const porRol = new Map([
  ["operador", "/embarques"], ["coordinador_logistico", "/embarques"],
  ["vendedor", "/cotizaciones"], ["contador", "/facturacion"],
]);

/** Prepara las páginas de uso frecuente cuando la sesión y el perfil están listos. */
export function PrecargaRutasFrecuentes() {
  const { user, loading, effectiveRole } = useAuth();

  useEffect(() => {
    if (!user || loading || !effectiveRole || ROLES_PORTAL_EXTERNO.has(effectiveRole)) return;

    const preferida = porRol.get(effectiveRole);
    if (!preferida || !hasRouteAccess(effectiveRole, preferida)) return;
    const cargar = () => precargarRutasFrecuentes(preferida);
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(cargar);
      return () => {
        if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(handle);
      };
    }

    const timeout = setTimeout(cargar, 1500);
    return () => clearTimeout(timeout);
  }, [user, loading, effectiveRole]);

  useEffect(() => {
    if (!user || loading || !effectiveRole || ROLES_PORTAL_EXTERNO.has(effectiveRole)) return;
    const anticipar = (evento: Event) => {
      const enlace = evento.target instanceof Element ? evento.target.closest("a") : null;
      if (!enlace || enlace.origin !== location.origin || enlace.pathname === location.pathname) return;
      if (hasRouteAccess(effectiveRole, enlace.pathname)) precargarRutasFrecuentes(enlace.pathname);
    };
    document.addEventListener("focusin", anticipar);
    document.addEventListener("pointerover", anticipar);
    return () => {
      document.removeEventListener("focusin", anticipar);
      document.removeEventListener("pointerover", anticipar);
    };
  }, [user, loading, effectiveRole]);

  return null;
}
