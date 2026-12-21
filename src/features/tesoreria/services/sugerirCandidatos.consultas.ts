/** Consultas de conciliación bancaria (CxC/CxP) y filtro de pagos vinculados. */
import { supabase } from "@/integrations/supabase/client";
import { deltaDiasIso } from "../domain/tolerancia";
import { CAP_LISTA } from "@/constants/queryCaps";
import type { Candidato, MonedaSoportada, SugerenciasResultado } from "./sugerirCandidatos.tipos";
import { acumularCandidatos } from "./sugerirCandidatos.paginado";
import { esPagoProveedorConciliable } from "./conciliacionPagoProveedorGuard";

export interface Ventana {
  desdeIso: string;
  hastaIso: string;
  min: number;
  max: number;
  moneda: MonedaSoportada;
  monto: number;
  fechaMov: string;
  cuenta: string | null;
  transferencia?: { organizacion: string; referencia: string };
}

/**
 * Tope de candidatos que se muestran. Se consulta uno más (`+ 1`) para poder
 * distinguir "hay exactamente 20" de "hay más de 20": con overflow no se puede
 * afirmar que un match sea único y la auto-conciliación debe abstenerse.
 */
export const LIMITE_SUGERENCIAS = 20;

/**
 * N15 (Ola 4): pagos que YA están ligados a un movimiento bancario vivo.
 * Sin este filtro, dos movimientos del mismo monto recibían el mismo "match
 * único" y la auto-conciliación masiva intentaba ligar ambos al mismo pago.
 */
async function pagosYaVinculados(pagoIds: string[], tipo: "cxc" | "cxp"): Promise<Set<string>> {
  if (pagoIds.length === 0) return new Set();
  const columna = tipo === "cxc" ? "pago_factura_id" : "pago_proveedor_id";
  const { data, error } = await supabase
    .from("bbva_movimientos")
    .select("pago_factura_id, pago_proveedor_id")
    .in(columna, pagoIds)
    .is("deleted_at", null)
    .limit(CAP_LISTA);
  // MNY: sin esta lectura no se sabe qué pagos ya están ligados; devolver un
  // set vacío ofrecería candidatos imposibles. Se propaga el error.
  if (error) throw error;
  const set = new Set<string>();
  // SAFE-CAST: supabase-js tipa ambas columnas como string | null.
  for (const row of (data ?? []) as Array<Record<string, string | null>>) {
    const id = row[columna];
    if (id) set.add(id);
  }
  return set;
}

/** Tamaño de página: uno más que el tope para detectar overflow. */
const TAM_PAGINA = LIMITE_SUGERENCIAS + 1;

/** Cargo bancario → pago a proveedor (egreso). */
export async function candidatosCxp(v: Ventana): Promise<SugerenciasResultado> {
  return acumularCandidatos(
    TAM_PAGINA,
    (desde, hasta) => {
      const q = supabase
        .from("pagos_proveedor")
        .select("id, fecha_pago, monto, moneda, referencia, lote_id, es_ajuste, metodo_pago, cuenta_bancaria_id, es_anticipo_aplicado, anticipos_aplicaciones(deleted_at), proveedor_facturas!inner(proveedor_nombre, proveedor_id, folio_interno, deleted_at, estado)")
        .eq("es_ajuste", false)
        .is("lote_id", null)
        .gte("fecha_pago", v.desdeIso)
        .lte("fecha_pago", v.hastaIso)
        .gte("monto", v.min)
        .lte("monto", v.max)
        .eq("moneda", v.moneda)
        .is("deleted_at", null)
        .is("proveedor_facturas.deleted_at", null)
        .neq("proveedor_facturas.estado", "Cancelada");
      const filtrada = v.transferencia && v.cuenta ? q.eq("organization_id", v.transferencia.organizacion)
        .eq("cuenta_bancaria_id", v.cuenta).eq("referencia", v.transferencia.referencia) : q;
      return filtrada
        .order("fecha_pago", { ascending: true })
        .order("id", { ascending: true })
        .range(desde, hasta);
    },
    (filas) => candidatosCxpDePagina(filas, v),
  );
}

interface FilaCxp {
  es_ajuste: boolean;
  es_anticipo_aplicado?: boolean;
  anticipos_aplicaciones?: { deleted_at: string | null }[];
  id: string;
  fecha_pago: string;
  monto: number | string;
  moneda: string;
  referencia: string | null;
  lote_id?: string | null;
  metodo_pago?: string | null;
  cuenta_bancaria_id?: string | null;
  proveedor_facturas?: { proveedor_nombre?: string; proveedor_id?: string; folio_interno?: string } | null;
}

/** Descarta pagos ya conciliados (individuales y miembros de un lote vivo). */
async function candidatosCxpDePagina(pagina: FilaCxp[], v: Ventana): Promise<Candidato[]> {
  const filas = pagina.filter(
    (p) => esPagoProveedorConciliable(p) && mismaCuenta(p, v),
  );
  if (filas.length === 0) return [];
  const vinculados = await pagosYaVinculados(filas.map((p) => p.id), "cxp");
  const out: Candidato[] = [];
  for (const p of filas) {
    if (vinculados.has(p.id)) continue;
    out.push({
      tipo: "cxp",
      pago_id: p.id,
      fecha: p.fecha_pago,
      referencia: p.referencia ?? "",
      monto: Number(p.monto),
      moneda: p.moneda,
      contraparte: p.proveedor_facturas?.proveedor_nombre ?? "—",
      contraparteId: p.proveedor_facturas?.proveedor_id,
      factura: p.proveedor_facturas?.folio_interno,
      delta_dias: deltaDiasIso(p.fecha_pago, v.fechaMov),
      delta_monto: Math.abs(Number(p.monto) - v.monto),
    });
  }
  return out;
}

interface FilaCxc {
  id: string;
  fecha_pago: string;
  monto: number | string;
  moneda: string;
  referencia: string | null;
  estado_rep?: string | null;
  cuenta_bancaria_id?: string | null;
  forma_pago?: string | null;
  lote_id?: string | null;
  facturas?: { cliente_nombre?: string; cliente_id?: string; numero?: string } | null;
}

/** Abono bancario → pago de cliente (ingreso). */
export async function candidatosCxc(v: Ventana): Promise<SugerenciasResultado> {
  return acumularCandidatos(
    TAM_PAGINA,
    (desde, hasta) => {
      const q = supabase
        .from("pagos_factura")
        .select("id, fecha_pago, monto, moneda, referencia, estado_rep, cuenta_bancaria_id, forma_pago, lote_id, facturas!inner(cliente_nombre, cliente_id, numero, deleted_at, estado)")
        .gte("fecha_pago", v.desdeIso)
        .lte("fecha_pago", v.hastaIso)
        .gte("monto", v.min)
        .lte("monto", v.max)
        .eq("moneda", v.moneda)
        .is("deleted_at", null)
        .is("facturas.deleted_at", null)
        .neq("facturas.estado", "Cancelada");
      const filtrada = v.transferencia && v.cuenta ? q.eq("organization_id", v.transferencia.organizacion)
        .eq("cuenta_bancaria_id", v.cuenta).eq("referencia", v.transferencia.referencia) : q;
      return filtrada
        .order("fecha_pago", { ascending: true })
        .order("id", { ascending: true })
        .range(desde, hasta);
    },
    (filas) => candidatosCxcDePagina(filas, v),
  );
}

async function candidatosCxcDePagina(pagina: FilaCxc[], v: Ventana): Promise<Candidato[]> {
  const filas = pagina.filter(p => !p.lote_id && p.estado_rep !== "Cancelado" &&
    mismaCuenta(p, v) &&
    !["01", "efectivo"].includes(p.forma_pago?.trim().toLowerCase() ?? ""));
  if (filas.length === 0) return [];
  const vinculados = await pagosYaVinculados(filas.map((p) => p.id), "cxc");
  const out: Candidato[] = [];
  for (const p of filas) {
    if (vinculados.has(p.id)) continue;
    out.push({
      tipo: "cxc",
      pago_id: p.id,
      fecha: p.fecha_pago,
      referencia: p.referencia ?? "",
      monto: Number(p.monto),
      moneda: p.moneda,
      contraparte: p.facturas?.cliente_nombre ?? "—",
      contraparteId: p.facturas?.cliente_id,
      factura: p.facturas?.numero,
      delta_dias: deltaDiasIso(p.fecha_pago, v.fechaMov),
      delta_monto: Math.abs(Number(p.monto) - v.monto),
    });
  }
  return out;
}

function mismaCuenta(p: FilaCxp | FilaCxc, v: Ventana) {
  if (v.transferencia) return p.cuenta_bancaria_id === v.cuenta &&
    p.referencia === v.transferencia.referencia && p.moneda === v.moneda;
  return !p.cuenta_bancaria_id || p.cuenta_bancaria_id === v.cuenta;
}
