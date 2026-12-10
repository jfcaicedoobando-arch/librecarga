/** Shared storage contract: logout must not download wizard chunks to erase private drafts. */
import { STORAGE_KEYS, getStorageRef, safeLocalStorage, safeSessionStorage } from "@/lib/browserStorage";

export const DRAFT_KEY_PREFIX = "lc:cotizacion:draft:";
export const EMBARQUE_DRAFT_KEY_PREFIX = "lc:embarque:draft:";
export const EMAILS_OCULTOS_PREFIX = "lc:proformas:emails-ocultos:";
export const SUSTITUCION_PREFIX = "sustitucion:";
export const PORTAL_SOLICITUD_PREFS_KEY = "lc-portal-solicitud-prefs";

function clearPrefix(kind: "local" | "session", prefix: string): void {
  const storage = getStorageRef(kind);
  if (!storage) return;
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  const safe = kind === "local" ? safeLocalStorage : safeSessionStorage;
  for (const key of keys) safe.removeItem(key);
}

export function clearAllDrafts(): void { clearPrefix("local", DRAFT_KEY_PREFIX); }
export function clearAllEmbarqueDrafts(): void { clearPrefix("local", EMBARQUE_DRAFT_KEY_PREFIX); }

/** Limpia PII/estado de UI de sesión que no forma parte de los drafts del wizard. */
export function clearSessionBrowserState(): void {
  clearPrefix("local", EMAILS_OCULTOS_PREFIX);
  clearPrefix("session", SUSTITUCION_PREFIX);
  clearPrefix("local", "lc:pago-programado:");
  clearPrefix("local", "lc:cobro-cliente:");
  safeLocalStorage.removeItem(PORTAL_SOLICITUD_PREFS_KEY);
  safeLocalStorage.removeItem(STORAGE_KEYS.navRecents);
}
