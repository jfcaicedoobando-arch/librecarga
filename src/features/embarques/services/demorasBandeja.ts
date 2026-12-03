import { supabase } from "@/integrations/supabase/client";
import { aDemoraBandeja, type DemoraBandeja } from "../domain/demorasBandeja";

const ESTADOS = ["pendiente", "autorizada", "rechazada"];
const BASE = "id, autorizacion_estado, deleted_at, moneda, created_at, embarque_id";
const LIMITE = 500;

/** Demoras con decisión de autorización de toda la empresa (más recientes primero). */
export async function fetchDemorasBandeja(organizationId: string): Promise<DemoraBandeja[]> {
  const [costo, venta] = await Promise.all([
    supabase.from("conceptos_costo")
      /* SOFT-DELETE-OK: rechazar demora la envía a papelera; aDemoraBandeja filtra las demás borradas */
      .select(`${BASE}, concepto, monto, embarques!conceptos_costo_embarque_id_fkey(expediente, cliente_nombre)`)
      .eq("organization_id", organizationId).in("autorizacion_estado", ESTADOS)
      .order("created_at", { ascending: false }).limit(LIMITE),
    supabase.from("conceptos_venta")
      /* SOFT-DELETE-OK: rechazar demora la envía a papelera; aDemoraBandeja filtra las demás borradas */
      .select(`${BASE}, descripcion, total, embarques!conceptos_venta_embarque_id_fkey(expediente, cliente_nombre)`)
      .eq("organization_id", organizationId).in("autorizacion_estado", ESTADOS)
      .order("created_at", { ascending: false }).limit(LIMITE),
  ]);
  if (costo.error) throw costo.error;
  if (venta.error) throw venta.error;
  const lista = [
    ...(costo.data ?? []).map((c) => aDemoraBandeja(c, "costo", c.concepto, c.monto)),
    ...(venta.data ?? []).map((v) => aDemoraBandeja(v, "venta", v.descripcion, v.total)),
  ].filter((d): d is DemoraBandeja => d !== null);
  return lista.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
}
