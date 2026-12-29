import { parseAsStringLiteral, useQueryStates } from "nuqs";
import { useMovimientos, useConciliacionResumen } from "@/features/tesoreria/hooks";
import type { EstadoFiltroAuxiliar } from "../domain/conciliacionPago";
import { alcances, limitesAuxiliar, naturalezasAuxiliar, type NaturalezaAuxiliar } from "../domain/alcanceConciliacion";

const filtros = {
  alcance: parseAsStringLiteral(alcances).withDefault("mes"),
  estado: parseAsStringLiteral(["Pendiente", "Conciliado", "Ignorado", "todos"] as const).withDefault("Pendiente"),
  sentido: parseAsStringLiteral(naturalezasAuxiliar).withDefault("ambos"),
};

export function useAlcanceAuxiliar(cuenta: string, mes: string, apertura?: string | null) {
  const [valores, cambiar] = useQueryStates(filtros);
  const { estado } = valores;
  const alcance = valores.alcance === "inicio" && !apertura ? "mes" : valores.alcance;
  const sentido = estado === "Pendiente" ? valores.sentido : "ambos";
  const rango = limitesAuxiliar(alcance, mes, apertura);
  const base = cuenta ? { cuenta_bancaria_id: cuenta, ...rango } : null;
  const filas = useMovimientos(base && { ...base, estado }, sentido);
  const resumen = useConciliacionResumen(base);
  const filtrar = (estado: EstadoFiltroAuxiliar, sentido: NaturalezaAuxiliar = "ambos") => {
    void cambiar({ estado, sentido });
  };
  return { filas, resumen, filtrar, alcance, estado, sentido, rango, cambiar };
}
