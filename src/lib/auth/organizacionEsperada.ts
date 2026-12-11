import { AuthOperationChangedError, captureAuthDataScope } from "./authOperationScope";

export const EVENTO_ORGANIZACION_CAMBIO = "lc:organizacion-cambio";

/** Comprueba el mismo contexto al iniciar y al terminar una lectura o escritura. */
export function organizacionEsperada() {
  const scope = captureAuthDataScope();
  const plataforma = scope.role === "super_admin";
  const comprobar = (error?: { message?: string } | null) => {
    scope.assertCurrent();
    if (plataforma && error?.message?.includes("LC_ORG_CAMBIO")) {
      window.dispatchEvent(new Event(EVENTO_ORGANIZACION_CAMBIO));
      throw new AuthOperationChangedError();
    }
  };
  return { plataforma, id: scope.organizationId, comprobar };
}
