import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { supabase } from "@/integrations/supabase/client";
import { aDemoraBandeja, type DemoraBandeja } from "../domain/demorasBandeja";

const ESTADOS = ["pendiente", "autorizada", "rechazada"];
const BASE = "id, autorizacion_estado, deleted_at, moneda, created_at, updated_at, embarque_id";
type Filtro = DemoraBandeja["estado"] | "todos";

/** Demoras con decisión de autorización de toda la empresa (más recientes primero). */
export async function fetchDemorasBandeja(organizationId: string, filtro: Filtro = "todos"): Promise<DemoraBandeja[]> {
  const estados = filtro === "todos" ? ESTADOS : [filtro];
  const [costo, venta] = await Promise.all([
    leerTodasLasPaginas("demoras.costo", (desde, hasta) => supabase.from("conceptos_costo")
      /* SOFT-DELETE-OK: rechazar demora la envía a papelera; aDemoraBandeja filtra las demás borradas */
      .select(`${BASE}, concepto, monto, embarques!conceptos_costo_embarque_id_fkey!inner(expediente, cliente_nombre)`)
      .eq("organization_id", organizationId).in("autorizacion_estado", estados)
      .is("embarques.deleted_at", null)
      .or("deleted_at.is.null,autorizacion_estado.eq.rechazada")
      .order("created_at", { ascending: false }).order("id").range(desde, hasta)),
    leerTodasLasPaginas("demoras.venta", (desde, hasta) => supabase.from("conceptos_venta")
      /* SOFT-DELETE-OK: rechazar demora la envía a papelera; aDemoraBandeja filtra las demás borradas */
      .select(`${BASE}, descripcion, total, embarques!conceptos_venta_embarque_id_fkey!inner(expediente, cliente_nombre)`)
      .eq("organization_id", organizationId).in("autorizacion_estado", estados)
      .is("embarques.deleted_at", null)
      .or("deleted_at.is.null,autorizacion_estado.eq.rechazada")
      .order("created_at", { ascending: false }).order("id").range(desde, hasta)),
  ]);
  const lista = [
    ...costo.map((c) => aDemoraBandeja(c, "costo", c.concepto, c.monto)),
    ...venta.map((v) => aDemoraBandeja(v, "venta", v.descripcion, v.total)),
  ].filter((d): d is DemoraBandeja => d !== null);
  return lista.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "") || a.id.localeCompare(b.id));
}

/** El avance abarca toda la empresa también cuando la lista tiene un filtro. */
export async function fetchAvanceDemoras(org: string) {
  const contar = async (tabla: "conceptos_costo" | "conceptos_venta", estado: string) => {
    const fk = tabla === "conceptos_costo" ? "conceptos_costo_embarque_id_fkey" : "conceptos_venta_embarque_id_fkey";
    const base = supabase.from(tabla)
      /* SOFT-DELETE-OK: sólo los rechazos incluyen papelera, igual que el listado. */
      .select(`id, embarques!${fk}!inner(id)`, { count: "exact", head: true })
      .eq("organization_id", org).eq("autorizacion_estado", estado)
      .is("embarques.deleted_at", null);
    const { count, error } = await (estado === "rechazada" ? base : base.is("deleted_at", null));
    if (error) throw error;
    if (count == null) throw new Error("No se pudo calcular el total de demoras.");
    return count;
  };
  const [pendiente, autorizada, rechazada] = await Promise.all(ESTADOS.map(async (estado) => {
    const [costos, ventas] = await Promise.all([contar("conceptos_costo", estado), contar("conceptos_venta", estado)]);
    return costos + ventas;
  }));
  const total = pendiente + autorizada + rechazada;
  return { pendiente, autorizada, rechazada, total, porcentaje: total ? Math.round((autorizada + rechazada) * 100 / total) : 0 };
}
