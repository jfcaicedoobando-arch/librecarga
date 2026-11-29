/**
 * Esquema y copy de la pantalla de restablecer/crear contraseña.
 * Extraído de `ResetPassword.tsx` para respetar el límite de 200 líneas
 * (Power of 10); sin cambios de comportamiento.
 */
import { z } from "zod";
import { passwordSchema } from "@/lib/passwords/policySchema";
import { COPY_VALIDACION } from "@/lib/copy/publicoCopy";
import { fetchUserContext, resolveLandingRoute } from "@/features/auth/services";
import type { AppRole } from "@/types/appRole";

/**
 * v13.312.19 — Ola 1 · PR-6 paso 2: migrado de 8 `useState` a RHF+zod.
 */
export const resetSchema = z
  .object({
    password: passwordSchema,
    password2: passwordSchema,
  })
  .refine((v) => v.password === v.password2, {
    path: ["password2"],
    message: COPY_VALIDACION.contrasenasNoCoinciden,
  });

export type ResetValues = z.infer<typeof resetSchema>;

export interface CopyPantallaReset {
  titulo: string;
  intro: string;
  exito: string;
  exitoDetalle: string;
  vencidoDetalle: string;
  vencidoAccion: string;
  vencidoDestino: string;
}

/**
 * Copy de la pantalla. `invitacion` = el usuario llegó por el enlace de
 * invitación al portal y todavía no tiene contraseña.
 */
export function copyPantalla(esInvitacion: boolean): CopyPantallaReset {
  return esInvitacion
    ? {
        titulo: "Crea tu contraseña",
        intro: "Define la contraseña con la que entrarás a tu portal de Libre Carga.",
        exito: "Tu contraseña quedó lista",
        exitoDetalle: "Te llevaremos a tu portal…",
        vencidoDetalle: "Pide a quien te invitó que te envíe una invitación nueva.",
        vencidoAccion: "Volver al inicio de sesión",
        vencidoDestino: "/login",
      }
    : {
        titulo: "Restablecer contraseña",
        intro: "Ingresa tu nueva contraseña para tu cuenta de Libre Carga.",
        exito: "Contraseña actualizada",
        exitoDetalle: "Te llevaremos al inicio de sesión…",
        vencidoDetalle: "Solicita otro enlace para restablecer tu contraseña.",
        vencidoAccion: "Solicitar otro enlace",
        vencidoDestino: "/login?recuperar=1",
      };
}

/** Resuelve la ruta de aterrizaje tras aceptar invitación, hidratando contexto si aún carga. */
export async function resolverDestinoInvitacion(
  authLoading: boolean,
  currentRole: AppRole | null | undefined,
): Promise<string> {
  let resolvedRole = currentRole ?? null;
  if (authLoading || resolvedRole == null) {
    const ctx = await fetchUserContext();
    if (ctx) {
      const orgRoleSeguro = ctx.orgRole === "super_admin" ? null : ctx.orgRole ?? null;
      resolvedRole = ctx.role === "super_admin" ? ctx.role : orgRoleSeguro ?? ctx.role;
    }
  }
  return resolveLandingRoute(resolvedRole);
}
