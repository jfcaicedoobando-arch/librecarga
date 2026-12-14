import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import type { TopTarifaRow, CosteoTarifaRecargo } from "../types";

type Vista = Database["public"]["Views"]["costeo_tarifas_vigentes_v"]["Row"];
type Recargo = Database["public"]["Tables"]["costeo_tarifa_recargos"]["Row"];

// La vista marca nullable incluso las claves de los INNER JOIN. Validamos las
// columnas imprescindibles antes de ordenar tarifas o calcular un precio.
const clave = z.string().min(1);
const requeridos = z.object({
  id: clave, organization_id: clave, agente_id: clave, agente_nombre: z.string(),
  dias_credito: z.number(), naviera_id: clave, naviera_nombre: z.string(), ruta_id: clave,
  puerto_origen_id: clave, puerto_destino_id: clave,
  puerto_origen_nombre: z.string(), puerto_destino_nombre: z.string(),
  tipo_contenedor_id: clave, tipo_contenedor_nombre: z.string(),
  moneda: clave, flete_base: z.number(), recargos_total: z.number(), total_comparable: z.number(),
  dias_libres_demoras: z.number(), vigente_desde: clave, vigente_hasta: clave,
  estado: z.enum(["borrador", "vigente", "vencida", "reemplazada"]),
  naviera_tiene_carta_garantia: z.boolean(), naviera_carta_garantia_activa: z.boolean(),
});

export function validarTarifaVigente(fila: Vista): TopTarifaRow {
  return { ...fila, ...requeridos.parse(fila) };
}

const clasificacion = z.object({
  lado: z.enum(["origen", "destino"]),
  base: z.enum(["por_unidad", "por_embarque"]).optional(),
  ambito: z.enum(["local", "internacional"]).optional(),
});

export function validarRecargo({ lado, base, ambito, ...resto }: Recargo): CosteoTarifaRecargo {
  return { ...resto, ...clasificacion.parse({ lado, base, ambito }) };
}
