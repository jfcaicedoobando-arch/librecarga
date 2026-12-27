import { useState } from "react";
import { useSugerirCandidatos } from "@/features/tesoreria/hooks";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import type { VinculoPdfMovimiento } from "./useVinculosPdfPorMovimiento";

export function useRevisionPago(movimiento: MovimientoBBVA | null, vinculo?: VinculoPdfMovimiento) {
  const [revisarPago, mostrarPago] = useState<string | null>(null);
  const directo = vinculo?.directo && movimiento?.id !== revisarPago;
  const consulta = useSugerirCandidatos(directo || movimiento?.traspaso_id ? null : movimiento);
  return { directo, mostrarPago, consulta };
}
