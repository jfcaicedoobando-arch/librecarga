import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
/**
 * Servicio: reconciliación a 3 columnas (Fase 2).
 *
 * Combina:
 * - Cotizado: costos de la versión aceptada (RPC obtener_costos_cotizacion_version).
 * - Refrescado: cotizado + delta aplicado al crear el embarque (Fase 1, tarifa_delta_jsonb).
 * - Real: monto REALMENTE facturado por el proveedor (partidas de facturas de
 *   proveedor vigentes, excluyendo canceladas). v13.823.370 (P1-2): antes se
 *   leía `conceptos_costo.monto`, que es el presupuesto clonado al convertir la
 *   cotización, así que un embarque sin ninguna factura mostraba "Real = 4,500 ·
 *   +0.0% · Dentro del rango". La fuente es `fetchReconciliacionEmbarque`, la
 *   misma que usa el tab Costos (no se duplica la regla).
 *
 * Devuelve filas alineadas por (concepto, moneda) listas para la UI.
 */
import { supabase } from "@/integrations/supabase/client";
import { obtenerEmbarqueInterno } from "./internoEmbarque";
import { fetchReconciliacionEmbarque } from "./reconciliacionCostos";
import { obtenerReconciliacionComplementaria } from "./reconciliacionComplementaria";
import {
  obtenerCostosCotizacionVersion,
  type CostoVersionado,
} from "@/features/cotizacion/services/versionado";
import {
  construirResumen,
  UMBRALES_DEFAULT,
  type UmbralesVarianza,
} from "@/lib/domain/versionadoCotizacion";
import {
  agruparRealesFacturados,
  buildFilas3C,
  obtenerDeltaAplicado,
  type ResultadoReconciliacion3C,
} from "./reconciliacion3Columnas.helpers";

export * from "./reconciliacion3Columnas.helpers";

const normKey = (concepto: string | null | undefined, moneda: string | null | undefined) =>
  `${(concepto ?? "").trim().toLowerCase()}|${(moneda ?? "").trim().toLowerCase()}`;

/**
 * Conserva el presupuesto del embarque para conceptos que no existen en
 * `cotizacion_costos` (p. ej. seguro de carga o demoras agregados en el
 * embarque), evitando que aparezcan con Cotizado 0.00 en Conciliación.
 */
export function completarCotizadosDesdeEmbarque(
  cotizados: CostoVersionado[],
  filasEmbarque: ReadonlyArray<{
    concepto: string;
    moneda: string;
    cotizado: number;
    ajuste_presupuestario?: boolean;
    origen?: string | null;
    cotizacion_costo_origen_id?: string | null;
  }>,
): CostoVersionado[] {
  const existentes = new Set(cotizados.map((c) => normKey(c.concepto, c.moneda)));
  const extras: CostoVersionado[] = [];
  for (const f of filasEmbarque) {
    if (f.ajuste_presupuestario || !(Number(f.cotizado) > 0)) continue;
    if (f.origen === "cotizacion" || f.cotizacion_costo_origen_id != null) continue;
    const key = normKey(f.concepto, f.moneda);
    if (existentes.has(key)) continue;
    extras.push({
      id: `emb-${key}`,
      cotizacion_id: "",
      version: 0,
      concepto: f.concepto,
      proveedor: "",
      moneda: f.moneda,
      cantidad: 1,
      costo_unitario: Number(f.cotizado),
      costo_total: Number(f.cotizado),
      precio_venta: 0,
      precio_total: 0,
    });
  }
  return extras.length > 0 ? [...cotizados, ...extras] : cotizados;
}

export async function obtenerReconciliacion3Columnas(
  embarqueId: string,
  umbrales: UmbralesVarianza = UMBRALES_DEFAULT,
  complementaria = false,
): Promise<ResultadoReconciliacion3C> {
  const scope = captureAuthOperationScope();
  // 1. Meta del embarque (cotizacion_id). El delta de Fase 1 vive en
  // `embarques_interno_v` desde FIX2 · B-1 (columna revocada a authenticated).
  const { data: emb, error: embErr } = await supabase
    .from("embarques")
    .select("cotizacion_id, organization_id, tipo_cambio_usd, tipo_cambio_eur")
    .eq("id", embarqueId)
    .is("deleted_at", null)
    .maybeSingle();
  scope.assertCurrent();
  if (embErr) throw new Error(embErr.message);
  if (!emb) {
    return {
      filas: [],
      resumen: construirResumen([], umbrales),
      tiene_cotizacion: false,
      version_aceptada: null,
    };
  }
  if (complementaria) {
    const resultado = await obtenerReconciliacionComplementaria(embarqueId, {
      usd: emb.tipo_cambio_usd,
      eur: emb.tipo_cambio_eur,
    }, umbrales);
    scope.assertCurrent();
    return resultado;
  }

  let cotizados: CostoVersionado[] = [];
  let versionAceptada: number | null = null;

  if (emb.cotizacion_id) {
    const { data: cotMeta, error: cotErr } = await supabase
      .from("cotizaciones")
      .select("version_aceptada")
      .eq("id", emb.cotizacion_id)
      .is("deleted_at", null)
      .maybeSingle();
    scope.assertCurrent();
    if (cotErr) throw new Error(cotErr.message);
    // Sin una cotización viva, versión null haría consultar sus costos actuales.
    if (!cotMeta) throw new Error("La cotización de origen ya no está disponible. Actualiza el embarque antes de consultar sus costos.");
    versionAceptada = cotMeta.version_aceptada ?? null;
    cotizados = await obtenerCostosCotizacionVersion(emb.cotizacion_id, versionAceptada);
  }

  // 2. Reales: monto facturado por proveedor (facturas vigentes, sin canceladas).
  // Se reutiliza el servicio del tab Costos para no duplicar la regla.
  const filasEmbarque = await fetchReconciliacionEmbarque(embarqueId);
  const reales = agruparRealesFacturados(filasEmbarque);
  const cotizadosCompletos = completarCotizadosDesdeEmbarque(cotizados, filasEmbarque);

  // 3. Delta del embarque (Fase 1) desde la vista interna (sólo staff).
  scope.assertCurrent();
  const interno = await obtenerEmbarqueInterno(embarqueId);
  scope.assertCurrent();
  const delta = obtenerDeltaAplicado(interno?.tarifa_delta_jsonb);

  const filas = buildFilas3C(cotizadosCompletos, delta, reales, umbrales);
  // Auditoría 2026-08-28 · Hallazgo 3: los totales se normalizan a MXN con el
  // TC del embarque (antes se sumaban monedas distintas y se rotulaban "USD").
  const tc = {
    usd: Number(emb.tipo_cambio_usd) || undefined,
    eur: Number(emb.tipo_cambio_eur) || undefined,
  };
  return {
    filas,
    resumen: construirResumen(filas, umbrales, tc),
    tiene_cotizacion: Boolean(emb.cotizacion_id),
    version_aceptada: versionAceptada,
  };
}
