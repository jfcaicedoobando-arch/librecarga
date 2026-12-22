import type { AppRole } from "@/types/appRole";

// El acceso de plataforma por sí mismo no equivale a una membresía financiera.
export const documentaInvoice = (role: AppRole | null | undefined) =>
  role === "admin_org" || role === "admin" || role === "contador";
export const revisaBanco = (role: AppRole | null | undefined) =>
  documentaInvoice(role) || role === "tesorero";

// El indicador de desarrollo sólo funciona con el servidor local. En la aplicación decide PostgreSQL.
export const conciliacion2027 =
  import.meta.env.VITE_CONCILIACION_2027 === "true" &&
  /^https?:\/\/((?:lc\.)?localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(import.meta.env.VITE_SUPABASE_URL ?? "");
