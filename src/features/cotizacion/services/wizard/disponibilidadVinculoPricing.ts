import { supabase } from "@/integrations/supabase/client";

export class VinculoClientePricingNoDisponible extends Error {}

export async function comprobarVinculoClientePricing() {
  const { data, error } = await supabase.rpc("pricing_vinculo_cliente_disponible");
  if (error) throw new VinculoClientePricingNoDisponible("No se pudo comprobar la disponibilidad del vínculo de Pricing. Reintenta antes de guardar.");
  if (data !== true) throw new VinculoClientePricingNoDisponible("El vínculo de Pricing para clientes existentes está pendiente de activación. Conserva esta solicitud y reintenta cuando esté disponible.");
}
