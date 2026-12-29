import { supabase } from "@/integrations/supabase/client";

// Lotes de identificadores de la misma factura. No se busca por importe, referencia ni fecha.
export async function leerAbonosFactura(org: string, pagos: readonly { id: string; cuenta: string }[], comprobar: () => void) {
  const filas = [];
  for (let i = 0; i < pagos.length; i += 80) {
    comprobar();
    const lote = pagos.slice(i, i + 80);
    const { data, error, count } = await supabase.from("bbva_movimientos")
      .select("id,cuenta_bancaria_id,pago_factura_id,fecha,abono,cargo,estado_conciliacion", { count: "exact" })
      .eq("organization_id", org).in("pago_factura_id", lote.map(p => p.id))
      .in("cuenta_bancaria_id", [...new Set(lote.map(p => p.cuenta))])
      .is("pago_factura_lote_id", null).is("deleted_at", null);
    comprobar();
    if (error || !data || data.length !== count) throw new Error("No se pudo comprobar el abono completo.");
    filas.push(...data);
  }
  return filas;
}
