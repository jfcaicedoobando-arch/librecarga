import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { diasEstadia, type PeriodicidadAlmacenaje } from "@/features/almacenaje/domain/calculo";
import { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import { fechaVigenciaCarga, tarifaCotizable } from "@/lib/date/fechaVigenciaCarga";
import {
  buildCostosAlmacenaje,
  esCantidadAlmacenajeValida,
  redondearCantidadAlmacenaje,
  type TarifaAlmacenajeCosteo,
} from "../domain/buildCostosAlmacenaje";
import { ValidacionPricing } from "../domain/ValidacionPricing";
import { AVISO_OPORTUNIDAD_PRICING, OPORTUNIDAD_PRICING, oportunidadCotizable } from "@/features/crm/services/pricing/oportunidadCotizable";

type TarifaRow = Pick<Tables<"costeo_tarifas">, "id" | "modo" | "moneda" | "flete_base" | "minimo" |
  "almacenaje_unidad_cobro" | "almacenaje_periodicidad" | "vigente_desde" | "vigente_hasta" | "estado" | "estado_aprobacion"> & {
    proveedor: { nombre: string } | null;
  };
type SolicitudRow = Pick<Tables<"crm_solicitudes_pricing">, "id" | "servicio" | "incluye_almacenaje" |
  "almacenaje_fecha_ingreso" | "almacenaje_fecha_salida" | "almacenaje_cantidad" | "almacenaje_notas" | "commodity" | "fecha_tentativa_carga">;

export async function leerTarifaAlmacenaje(organizationId: string, tarifaId: string): Promise<TarifaRow | null> {
  const { data, error } = await supabase.from("costeo_tarifas")
    .select("id, modo, moneda, flete_base, minimo, almacenaje_unidad_cobro, almacenaje_periodicidad, vigente_desde, vigente_hasta, estado, estado_aprobacion, proveedor:proveedores(nombre)")
    .eq("organization_id", organizationId).eq("id", tarifaId).maybeSingle();
  if (error) throw error;
  return data;
}

async function leerSolicitud(organizationId: string, solicitudId: string): Promise<SolicitudRow | null> {
  const { data, error } = await supabase.from("crm_solicitudes_pricing")
    .select(`id, servicio, incluye_almacenaje, almacenaje_fecha_ingreso, almacenaje_fecha_salida, almacenaje_cantidad, almacenaje_notas, commodity, fecha_tentativa_carga, organization_id, oportunidad_id, ${OPORTUNIDAD_PRICING}`)
    .eq("organization_id", organizationId).eq("id", solicitudId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (data && !oportunidadCotizable(data)) throw new ValidacionPricing(AVISO_OPORTUNIDAD_PRICING);
  return data;
}

function validarTarifa(tar: TarifaRow | null): asserts tar is TarifaRow {
  if (!tar || tar.modo !== "Almacenaje" || tar.estado !== "vigente" || tar.estado_aprobacion !== "vigente") {
    throw new ValidacionPricing("La tarifa de almacenaje ya no está vigente; elige otra.");
  }
  if (!tar.almacenaje_unidad_cobro || !["Diaria", "Semanal", "Mensual"].includes(tar.almacenaje_periodicidad ?? "")) {
    throw new ValidacionPricing("La tarifa de almacenaje no tiene unidad y periodicidad completas.");
  }
}

function validarSolicitud(sol: SolicitudRow | null): asserts sol is SolicitudRow {
  if (!sol || (sol.servicio !== "Almacenaje" && !sol.incluye_almacenaje)) {
    throw new ValidacionPricing("La solicitud ya no está disponible o no incluye almacenaje.");
  }
}

function fechasValidas(sol: SolicitudRow) {
  const ingreso = sol.almacenaje_fecha_ingreso ?? "";
  const salida = sol.almacenaje_fecha_salida ?? "";
  const dias = diasEstadia(ingreso, salida);
  if (!ingreso || !salida || !dias) throw new ValidacionPricing("Captura fechas válidas de ingreso y salida en la solicitud de Pricing.");
  return { ingreso, salida, dias };
}

function fuenteCosteo(tar: TarifaRow): TarifaAlmacenajeCosteo {
  return {
    id: tar.id, flete_base: tar.flete_base, minimo: tar.minimo, moneda: tar.moneda,
    proveedor: tar.proveedor?.nombre ?? "Almacén proveedor", unidad: tar.almacenaje_unidad_cobro!,
    periodicidad: tar.almacenaje_periodicidad as PeriodicidadAlmacenaje,
  };
}

export async function fetchPrefillAlmacenaje(organizationId: string, tarifaId: string, solicitudId: string) {
  const [tar, sol] = await Promise.all([
    leerTarifaAlmacenaje(organizationId, tarifaId), leerSolicitud(organizationId, solicitudId),
  ]);
  validarTarifa(tar); validarSolicitud(sol);
  const { ingreso, salida, dias } = fechasValidas(sol);
  if (!tarifaCotizable(tar, fechaVigenciaCarga(ingreso))) {
    throw new ValidacionPricing("La tarifa no cubre la fecha de ingreso al almacén. Elige otra en Pricing.");
  }
  const recargos = await fetchRecargosDeTarifa(tarifaId);
  const fuente = fuenteCosteo(tar);
  const rawCantidad = sol.almacenaje_cantidad ?? 1;
  if (!esCantidadAlmacenajeValida(rawCantidad)) {
    throw new ValidacionPricing("La cantidad de almacenaje debe ser mayor a 0 con hasta 3 decimales.");
  }
  const cantidad = redondearCantidadAlmacenaje(rawCantidad);
  return {
    solicitudId: sol.id, servicio: sol.servicio, ingreso, salida, cantidad,
    notas: sol.almacenaje_notas ?? "", commodity: sol.commodity?.trim() || "", proveedor: fuente.proveedor,
    moneda: tar.moneda === "MXN" ? "MXN" as const : "USD" as const,
    costos: buildCostosAlmacenaje({ tarifa: fuente, recargos, markup: 0.15, dias, cantidad }),
  };
}
