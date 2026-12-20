import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";

export async function fetchEmbarquesCliente(clienteId: string) {
  return leerTodasLasPaginas("cliente.embarques", (desde, hasta) =>
    supabase
      .from("embarques")
      .select(
        "id, expediente, modo, tipo, estado, etd, eta, puerto_origen, puerto_destino, aeropuerto_origen, aeropuerto_destino, ciudad_origen, ciudad_destino, cliente_nombre",
      )
      .eq("cliente_id", clienteId)
      // M-16: sólo embarques vivos en el detalle del cliente.
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .range(desde, hasta),
  );
}

export async function fetchCotizacionesCliente(clienteId: string) {
  return leerTodasLasPaginas("cliente.cotizaciones", (desde, hasta) =>
    supabase
      .from("cotizaciones")
      .select(
        "id, folio, modo, tipo, origen, destino, estado, subtotal, moneda, created_at",
      )
      .eq("cliente_id", clienteId)
      // v13.756.0: sólo cotizaciones vivas en el detalle del cliente.
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .range(desde, hasta),
  );
}
