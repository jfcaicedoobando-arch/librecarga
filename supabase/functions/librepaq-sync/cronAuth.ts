import { timingSafeEqual } from "../_shared/timingSafe.ts";

// Mantener la clave de proyecto para instalaciones existentes. El identificador
// lp1_ corresponde únicamente al trabajo contable de LibrePaq en Vault.
export async function authorizedCron(
  headers: Headers,
  projectKey: string | undefined,
  verify: (digest: string) => Promise<unknown>,
): Promise<boolean> {
  const value = headers.get("X-Cron-Secret") ?? "";
  if (projectKey && timingSafeEqual(projectKey, value)) return true;
  if (!/^lp1_[0-9a-f]{64}$/.test(value)) return false;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const digest = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return (await verify(digest)) === true;
}
