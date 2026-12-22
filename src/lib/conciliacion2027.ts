// Solo el laboratorio puede optar por la nueva ruta. No sustituir el cliente ni su sesión.
export const conciliacion2027 =
  import.meta.env.VITE_CONCILIACION_2027 === "true" &&
  /^https?:\/\/((?:lc\.)?localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(import.meta.env.VITE_SUPABASE_URL ?? "");
