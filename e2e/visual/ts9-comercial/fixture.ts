import { createClient } from "@supabase/supabase-js";
import { cotizacion, emisor } from "../../../tests/pdf/fixtures";
import { TASA_IVA } from "@/lib/financial/financialUtils";

// Playwright intercepta cada solicitud REST del SDK dentro del origen de la prueba.
export const supabase = createClient("http://127.0.0.1:8096", "fixture", {
  auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
});
export const useOrgActiva = () => ({ organizationId: "org-a" });
export const useTasaIVA = () => ({ data: TASA_IVA });
export const useTiposContenedor = () => ({ data: [] });
export const useTcDofPorFecha = () => ({ data: { usdMxn: 18.5, fecha: "2026-10-01" }, isFetching: false });
export const cargarEmisorDocumento = async () => emisor;
export const fetchCotizacionById = async (id: string) => id === "cot-a" ? { ...cotizacion, id, organization_id: "org-a" } : null;
export const registrarActividad = async () => undefined;
