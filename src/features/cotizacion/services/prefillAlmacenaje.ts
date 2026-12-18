import { supabase } from "@/integrations/supabase/client";
import { diasEstadia, type PeriodicidadAlmacenaje } from "@/features/almacenaje/domain/calculo";
import { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import { fechaVigenciaCarga, tarifaCotizable } from "@/lib/date/fechaVigenciaCarga";
import { buildCostosAlmacenaje, type TarifaAlmacenajeCosteo } from "../domain/buildCostosAlmacenaje";
import { ValidacionPricing } from "../domain/ValidacionPricing";

function unidadValida(valor: string | null): valor is PeriodicidadAlmacenaje {
  return valor === "Diaria" || valor === "Semanal" || valor === "Mensual";
}

export async function fetchPrefillAlmacenaje(organizationId: string, tarifaId: string, solicitudId: string) {
  const [t, s] = await Promise.all([
    supabase.from("costeo_tarifas").select("id, modo, moneda, flete_base, minimo, almacenaje_unidad_cobro, almacenaje_periodicidad, vigente_desde, vigente_hasta, estado, estado_aprobacion, proveedor:proveedores(nombre)")
      .eq("organization_id", organizationId).eq("id", tarifaId).maybeSingle(),
    supabase.from("crm_solicitudes_pricing").select("id, servicio, incluye_almacenaje, almacenaje_fecha_ingreso, almacenaje_fecha_salida, almacenaje_cantidad, almacenaje_notas, commodity, fecha_tentativa_carga")
      .eq("organization_id", organizationId).eq("id", solicitudId).is("deleted_at", null).maybeSingle(),
  ]);
  if (t.error) throw t.error;
  if (s.error) throw s.error;
  const tar = t.data; const sol = s.data;
  if (!tar || tar.modo !== "Almacenaje" || tar.estado !== "vigente" || tar.estado_aprobacion !== "vigente") {
    throw new ValidacionPricing("La tarifa de almacenaje ya no está vigente; elige otra.");
  }
  if (!sol || (sol.servicio !== "Almacenaje" && !sol.incluye_almacenaje)) {
    throw new ValidacionPricing("La solicitud ya no está disponible o no incluye almacenaje.");
  }
  const ingreso = sol.almacenaje_fecha_ingreso ?? "";
  const salida = sol.almacenaje_fecha_salida ?? "";
  const dias = diasEstadia(ingreso, salida);
  if (!ingreso || !salida || !dias) throw new ValidacionPricing("Captura fechas válidas de ingreso y salida en la solicitud de Pricing.");
  if (!tarifaCotizable(tar, fechaVigenciaCarga(ingreso))) {
    throw new ValidacionPricing("La tarifa no cubre la fecha de ingreso al almacén. Elige otra en Pricing.");
  }
  if (!tar.almacenaje_unidad_cobro || !unidadValida(tar.almacenaje_periodicidad)) {
    throw new ValidacionPricing("La tarifa de almacenaje no tiene unidad y periodicidad completas.");
  }
  const recargos = await fetchRecargosDeTarifa(tarifaId);
  const fuente: TarifaAlmacenajeCosteo = {
    id: tar.id, flete_base: tar.flete_base, minimo: tar.minimo, moneda: tar.moneda,
    proveedor: tar.proveedor?.nombre ?? "Almacén proveedor", unidad: tar.almacenaje_unidad_cobro,
    periodicidad: tar.almacenaje_periodicidad,
  };
  const cantidad = Math.max(1, Math.floor(sol.almacenaje_cantidad ?? 1));
  return {
    solicitudId: sol.id, servicio: sol.servicio, ingreso, salida, cantidad,
    notas: sol.almacenaje_notas ?? "", commodity: sol.commodity?.trim() || "", proveedor: fuente.proveedor,
    moneda: tar.moneda === "MXN" ? "MXN" as const : "USD" as const,
    costos: buildCostosAlmacenaje({ tarifa: fuente, recargos, markup: 0.15, dias, cantidad }),
  };
}
