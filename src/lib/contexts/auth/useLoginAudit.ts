import { useCallback, useEffect, useRef } from "react";
import type { User } from "@supabase/supabase-js";
import { safeSessionStorage, loginLoggedKey } from "@/lib/browserStorage";
import { insertLoginAudit } from "@/features/auth/services/loginAudit";

/**
 * Registra la actividad de login en bitácora una sola vez por sesión por usuario,
 * con guarda en sessionStorage para evitar re-loguear en refresh de pestaña.
 */
export function useLoginAudit(
  user: User | null,
  lastEvent: "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED" | null,
) {
  const hasLoggedLogin = useRef(false);
  const prevUserIdRef = useRef<string | null>(user?.id ?? null);

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (lastEvent === "SIGNED_OUT" || prevUserIdRef.current !== currentUserId) {
      hasLoggedLogin.current = false;
      prevUserIdRef.current = currentUserId;
    }
    if (lastEvent !== "SIGNED_IN" || !user || hasLoggedLogin.current) return;
    const key = loginLoggedKey(user.id);
    if (safeSessionStorage.getItem(key)) {
      hasLoggedLogin.current = true;
      return;
    }
    const t = setTimeout(() => {
      hasLoggedLogin.current = true;
      safeSessionStorage.setItem(key, "1");
      insertLoginAudit(user.id, user.email ?? "");
    }, 100);
    return () => clearTimeout(t);
  }, [lastEvent, user]);

  const clearLoginAudit = useCallback((userId: string | undefined) => {
    hasLoggedLogin.current = false;
    if (!userId) return;
    safeSessionStorage.removeItem(loginLoggedKey(userId));
  }, []);

  return { clearLoginAudit };
}
