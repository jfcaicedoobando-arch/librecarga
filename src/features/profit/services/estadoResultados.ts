/**
 * Fuente de datos del Estado de Resultados mensual.
 * Filtra embarques por ETA dentro del mes en estados contables (excluye
 * Cotización/Borrador/Cancelado — ver `ESTADOS_EMBARQUE_NO_CONTABLES`) y trae
 * TODOS los conceptos_venta / conceptos_costo asociados, paginando por lotes
 * para no truncar silenciosamente resultados por el tope implícito de
 * PostgREST (nunca se presenta un total parcial como si fuera exacto).
 */
import { supabase } from "@/integrations/supabase/client";
import { rangoMes } from "@/features/facturacion/domain/proyeccionFacturacion";
import { fetchVentaFacturadaEmbarques } from "@/features/facturacion";
import { ESTADOS_EMBARQUE_NO_CONTABLES } from "@/features/embarques/domain/estadosContables";
import {
  buildEstadoResultados,
  type EstadoResultados,
  type EmbarqueER,
  type ConceptoVentaER,
  type ConceptoCostoER,
} from "@/features/profit/domain/estadoResultados";

interface Params {
  organizationId: string | null;
  year: number;
  month: number;
}

/** Tamaño de lote. NO es un tope de resultados: se leen lotes hasta uno incompleto. */
const BATCH_SIZE = 1000;
/** Tope duro de lotes. Si se excede, se propaga error explícito en vez de un total parcial. */
const MAX_BATCHES = 50;
const IDS_POR_FILTRO = 100; // ~4 KiB de UUID codificados, independientemente de la paginación.
const LIMITE = "LC_ESTADO_RESULTADOS_LIMITE_EXCEDIDO: se excedió el tope de lectura del Estado de Resultados";

type Builder<T> = { range(a: number, b: number): PromiseLike<{ data: T[] | null; error: unknown }> };

async function leerTodosLosLotes<T>(build: () => Builder<T>): Promise<T[]> {
  const acumulado: T[] = [];
  for (let batch = 0, offset = 0; ; batch += 1, offset += BATCH_SIZE) {
    if (batch >= MAX_BATCHES) {
      throw new Error(LIMITE);
    }
    const { data, error } = await build().range(offset, offset + BATCH_SIZE - 1);
    if (error) throw error;
    const lote = data ?? [];
    acumulado.push(...lote);
    if (lote.length < BATCH_SIZE) return acumulado;
  }
}

export async function fetchEstadoResultadosMes(p: Params): Promise<EstadoResultados> {
  const { desde, hasta } = rangoMes(p.year, p.month);

  const embarques = await leerTodosLosLotes<EmbarqueER & { estado: string }>(() => {
    let q = supabase
      .from("embarques")
      .select("id, modo, tipo_cambio_usd, tipo_cambio_eur, estado")
      .gte("eta", desde)
      .lte("eta", hasta)
      .not("estado", "in", `(${ESTADOS_EMBARQUE_NO_CONTABLES.join(",")})`)
      .is("deleted_at", null)
      .order("id", { ascending: true });
    if (p.organizationId) q = q.eq("organization_id", p.organizationId);
    // SAFE-CAST: el builder de Supabase no infiere el tipo de fila del select
    // literal; las columnas pedidas coinciden 1:1 con EmbarqueER + estado.
    return q as unknown as Builder<EmbarqueER & { estado: string }>;
  });

  const ids = embarques.map((e) => e.id);
  if (ids.length === 0) {
    return buildEstadoResultados([], [], []);
  }

  // AUD-ANALISIS-8: venta = facturas timbradas vigentes − notas de crédito
  // (sin IVA); un embarque sin factura no aporta venta.
  const ventas: ConceptoVentaER[] = await fetchVentaFacturadaEmbarques(ids);

  const costos: Array<ConceptoCostoER & { id: string }> = [];
  for (let i = 0; i < ids.length; i += IDS_POR_FILTRO) {
    const lote = ids.slice(i, i + IDS_POR_FILTRO);
    const filas = await leerTodosLosLotes(() =>
      supabase
        .from("conceptos_costo")
        .select("id, embarque_id, concepto, monto, moneda")
        .in("embarque_id", lote)
        .is("deleted_at", null)
        .order("id", { ascending: true }),
    );
    if (costos.length + filas.length >= BATCH_SIZE * MAX_BATCHES) throw new Error(LIMITE);
    costos.push(...filas);
  }
  // Restaurar el orden global por UUID de la consulta original antes de acumular.
  if (ids.length > IDS_POR_FILTRO) costos.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  const embER: EmbarqueER[] = embarques.map((e) => ({
    id: e.id,
    modo: e.modo,
    tipo_cambio_usd: e.tipo_cambio_usd,
    tipo_cambio_eur: e.tipo_cambio_eur,
  }));

  return buildEstadoResultados(embER, ventas, costos);
}
