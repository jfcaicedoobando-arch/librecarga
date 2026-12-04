import { Navigate, useLocation } from "react-router";
import { useEffect } from "react";
import { useAuth } from "@/lib/contexts/AuthContext";
import type { AppRole } from "@/types/appRole";
import { anyRoleSatisfies } from "@/lib/auth/roleHierarchy";
import { resolveProtectedRouteRedirect } from "@/features/auth/utils/resolveProtectedRouteRedirect";
import { notifyWarning } from "@/lib/ui/appFeedback";
import { ERROR_CODES } from "@/lib/domain/errorCatalog";
import { RouteLoadingSkeleton } from "@/components/ui/RouteLoadingSkeleton";

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: readonly AppRole[];
  /** Roles bloqueados explícitamente aunque satisfagan un rol lógico (ej. `viewer`). */
  excludedRoles?: readonly AppRole[];
  /**
   * R-12.2: los guards anidados viven DENTRO del layout. Un spinner de alto
   * completo empujaba el contenido y provocaba un parpadeo del sidebar al
   * resolverse la sesión; con `inline` el placeholder ocupa sólo el área de
   * contenido.
   */
  inline?: boolean;
}

export function ProtectedRoute({ children, allowedRoles, excludedRoles, inline = false }: ProtectedRouteProps) {
  const { user, role, effectiveRole, organization, loading, profileError } = useAuth();
  const location = useLocation();

  const rolBloqueado = Boolean(effectiveRole && excludedRoles?.includes(effectiveRole));
  const sinAcceso =
    !loading &&
    Boolean(user) &&
    // A1/M-2 (fail-closed): sin rol resuelto NO se monta Layout ni módulo interno.
    (!effectiveRole ||
      rolBloqueado ||
      (allowedRoles !== undefined && !anyRoleSatisfies(allowedRoles, effectiveRole)));

  // Aviso al usuario por qué fue redirigido por falta de permisos (no cuando hubo error de carga).
  useEffect(() => {
    if (sinAcceso && !profileError) {
      notifyWarning(undefined, {
        title: "No tienes acceso a esa sección",
        errorCode: ERROR_CODES.FORBIDDEN,
        method: "PROTECTED_ROUTE",
        context: {
          from: location.pathname,
          motivo: effectiveRole ? "permiso-modulo" : "sin-rol-org",
        },
      });
    }
  }, [sinAcceso, profileError, location.pathname, effectiveRole]);

  if (loading) {
    return <RouteLoadingSkeleton inline={inline} />;
  }

  if (!user) {
    // P-07: conservar el deep-link solicitado para volver tras el login.
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const redirectTo = resolveProtectedRouteRedirect({
    role,
    effectiveRole,
    organization,
    pathname: location.pathname,
  });
  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  if (sinAcceso) {
    // RG1: antes íbamos a "/" y HomeRoute rebotaba a "/inicio" → bucle infinito.
    // UIA-04: distinguimos "sin rol/org" de "rol sin permiso para este módulo".
    // Frente 1: si el rol/perfil no se resolvió por una falla técnica (no por
    // falta de permisos), avisamos con el motivo "error-carga" para ofrecer
    // "Reintentar" en vez de pedir que un admin dé de alta a la persona.
    return (
      <Navigate
        to="/sin-acceso"
        replace
        state={{
          motivo: profileError ? "error-carga" : effectiveRole ? "permiso-modulo" : "sin-rol-org",
          from: location.pathname,
        }}
      />
    );
  }

  return <>{children}</>;
}
