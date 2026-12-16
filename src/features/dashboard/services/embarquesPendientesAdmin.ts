/**
 * Servicio: embarques pendientes de cierre administrativo.
 * Encapsula el acceso a `@/integrations/supabase/client` para que los hooks
 * cumplan la regla de arquitectura Pages → Hooks → Services → Lib.
 */
import { differenceInDays } from "date-fns/differenceInDays";
import { parseISO } from "date-fns/parseISO";
import { supabase } from "@/integrations/supabase/client";


/** v13.380.0 — `Por liquidar` se suma al pendiente administrativo. */
export type EstadoPendienteAdmin = "Entregado" | "EIR" | "Por liquidar";

export interface EmbarquePendienteAdminItem {
  id: string;
  expediente: string | null;
  cliente_nombre: string;
  estado: EstadoPendienteAdmin;
  diasEnEstado: number;
}

export interface EmbarquesPendientesAdminData {
  entregadosCount: number;
  eirCount: number;
  porLiquidarCount: number;
  topAntiguos: EmbarquePendienteAdminItem[];
}

const COLUMNS = "id, expediente, cliente_nombre, estado, updated_at";
const ESTADOS = ["Entregado", "EIR", "Por liquidar"] as const satisfies readonly EstadoPendienteAdmin[];

function diasDesde(iso: string | null | undefined): number {
  if (!iso) return 0;
  try {
    return Math.max(0, differenceInDays(new Date(), parseISO(iso)));
  } catch {
    return 0;
  }
}

export async function fetchEmbarquesPendientesAdmin(): Promise<EmbarquesPendientesAdminData> {
  const obtenerConteo = async (estado: EstadoPendienteAdmin) => {
    const { count, error } = await supabase.from("embarques")
      .select("id", { count: "exact", head: true })
      .eq("estado", estado)
      .is("deleted_at", null);
    if (error) throw error;
    if (count === null) throw new Error("No se pudo obtener el conteo de embarques.");
    return count;
  };
  const [entregadosCount, eirCount, porLiquidarCount, top] = await Promise.all([
    obtenerConteo("Entregado"),
    obtenerConteo("EIR"),
    obtenerConteo("Por liquidar"),
    supabase.from("embarques").select(COLUMNS)
      .in("estado", ESTADOS)
      .is("deleted_at", null)
      .order("updated_at", { ascending: true })
      .order("id")
      .limit(10),
  ]);
  if (top.error) throw top.error;

  const topAntiguos: EmbarquePendienteAdminItem[] = (top.data ?? []).map((r) => ({
    id: r.id,
    expediente: r.expediente,
    cliente_nombre: r.cliente_nombre ?? "—",
    estado: r.estado as EstadoPendienteAdmin,
    diasEnEstado: diasDesde(r.updated_at),
  }));

  return { entregadosCount, eirCount, porLiquidarCount, topAntiguos };
}
