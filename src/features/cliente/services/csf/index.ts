import { supabase } from "@/integrations/supabase/client";
import { AUTH_ERROR_MESSAGES } from "@/constants/authMessages";
import { fetchWithRetry } from "@/lib/net/fetchWithRetry";

export interface CsfParsedData {
  nombre?: string;
  rfc?: string;
  cp?: string;
  direccion?: string;
  ciudad?: string;
  estado?: string;
  regimen_fiscal?: string;
}

/**
 * Sube un PDF de Constancia de Situación Fiscal y extrae los datos fiscales.
 * La lectura de un PDF puede consumir créditos aunque se pierda la respuesta.
 * Ante un error el operador decide si vuelve a enviarlo.
 */
export async function parseCsf(file: File, organizationId: string | null): Promise<CsfParsedData> {
  if (!organizationId) throw new Error("Selecciona una empresa para leer la constancia.");
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error(AUTH_ERROR_MESSAGES.csfSessionRequired);
  }

  const res = await fetchWithRetry(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/parse-csf`,
    () => {
      const formData = new FormData();
      formData.append("file", file);
      return {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "x-organization-id": organizationId },
        body: formData,
      };
    },
    { maxAttempts: 1 },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Error al procesar el documento" }));
    throw new Error(err.error || "Error al procesar el documento");
  }

  return res.json();
}
