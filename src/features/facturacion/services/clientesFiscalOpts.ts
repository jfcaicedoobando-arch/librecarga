import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";

export interface ClienteFiscalOpt {
  id: string;
  nombre: string;
  rfc: string | null;
  codigo_postal: string | null;
  regimen_fiscal: string | null;
  uso_cfdi_default: string | null;
  dias_credito: number | null;
  limite_credito_mxn: number | null;
}

/** Catálogo completo (paginado) de clientes con datos fiscales para diálogos de facturación. */
export async function fetchClientesFiscalOpts(): Promise<ClienteFiscalOpt[]> {
  return leerTodasLasPaginas("facturacion.fetchClientesFiscalOpts", (desde, hasta) =>
    supabase
      .from("clientes")
      .select("id, nombre, rfc, codigo_postal, regimen_fiscal, uso_cfdi_default, dias_credito, limite_credito_mxn")
      .is("deleted_at", null)
      .order("nombre")
      .order("id", { ascending: true })
      .range(desde, hasta),
  );
}
