import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { construirFilaReconciliacion, construirResumen, type UmbralesVarianza } from "@/lib/domain/versionadoCotizacion";
import { convertirMxn, type TiposCambio } from "@/lib/financial/convertir";
import { sumarMontos } from "@/lib/financial/financialUtils";
import { fetchReconciliacionEmbarque, type FilaReconciliacion } from "./reconciliacionCostos";
import type { ResultadoReconciliacion3C } from "./reconciliacion3Columnas.helpers";

type Contrato = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      atribucion_costos_conciliacion: { Args: { p_embarque_id: string }; Returns: Json };
    };
  };
};
const cliente = z.custom<SupabaseClient<Contrato>>(v => v === supabase && typeof supabase.rpc === "function");
const atribucion = z.object({
  origen: z.uuid(),
  tcUsd: z.number().nullable(),
  tcEur: z.number().nullable(),
  costosOrigen: z.array(z.uuid()).min(1),
  costosSustituidos: z.array(z.uuid()),
});

function valorarCompras(fila: FilaReconciliacion, tc: TiposCambio) {
  let real = 0;
  let tieneFactura = false;
  let faltaTc = false;
  if (fila.ajuste_presupuestario) return { real, tieneFactura, faltaTc };
  for (const factura of fila.facturas) {
    if (factura.estatus_pago === "Borrador") continue;
    const tcDoc = Number(factura.tipo_cambio_usd);
    const tasas = tcDoc > 1 && Number.isFinite(tcDoc) ? { usd: tcDoc, eur: tcDoc } : tc;
    const monto = convertirMxn(factura.monto_original ?? factura.monto, factura.moneda ?? fila.moneda, tasas);
    real = sumarMontos([real, monto.mxn ?? 0]);
    tieneFactura ||= !monto.tcFaltante;
    faltaTc ||= monto.tcFaltante;
  }
  return { real, tieneFactura, faltaTc };
}

export async function obtenerReconciliacionComplementaria(
  embarqueId: string,
  tcDestino: TiposCambio,
  umbrales: UmbralesVarianza,
): Promise<ResultadoReconciliacion3C> {
  const scope = captureAuthOperationScope();
  const { data, error } = await cliente.parse(supabase).rpc("atribucion_costos_conciliacion", { p_embarque_id: embarqueId });
  scope.assertCurrent();
  if (error) throw error;
  if (!data) throw new Error("No se obtuvo la atribución aprobada para este embarque.");
  const mapa = atribucion.parse(data);
  const [origen, destino] = await Promise.all([
    fetchReconciliacionEmbarque(mapa.origen),
    fetchReconciliacionEmbarque(embarqueId),
  ]);
  scope.assertCurrent();
  const atribuidos = new Set(mapa.costosOrigen);
  const sustituidos = new Set(mapa.costosSustituidos);
  const grupos = [
    { rows: origen.filter(fila => atribuidos.has(fila.concepto_costo_id)), tc: { usd: mapa.tcUsd, eur: mapa.tcEur } },
    { rows: destino.filter(fila => !sustituidos.has(fila.concepto_costo_id)), tc: tcDestino },
  ];
  const ejes = new Map<string, { concepto: string; presupuesto: number; real: number; tieneFactura: boolean; faltaTc: boolean }>();
  for (const { rows, tc } of grupos) {
    for (const fila of rows) {
      const concepto = fila.concepto.trim();
      const clave = concepto.toLowerCase();
      const eje = ejes.get(clave) ?? { concepto, presupuesto: 0, real: 0, tieneFactura: false, faltaTc: false };
      const presupuesto = convertirMxn(fila.cotizado, fila.moneda, tc);
      const compras = valorarCompras(fila, tc);
      eje.presupuesto = sumarMontos([eje.presupuesto, presupuesto.mxn ?? 0]);
      eje.real = sumarMontos([eje.real, compras.real]);
      eje.tieneFactura ||= compras.tieneFactura;
      eje.faltaTc ||= presupuesto.tcFaltante || compras.faltaTc;
      ejes.set(clave, eje);
    }
  }
  const filas = Array.from(ejes.values(), eje => construirFilaReconciliacion({
    concepto: eje.concepto,
    moneda: "MXN",
    cotizado: eje.presupuesto,
    refrescado: eje.presupuesto,
    real: eje.real,
    sin_factura: !eje.tieneFactura,
    pendiente_tc: eje.faltaTc,
  }, umbrales));
  return {
    filas,
    resumen: construirResumen(filas, umbrales),
    tiene_cotizacion: false,
    version_aceptada: null,
    complementaria: true,
  };
}
