import { useState } from "react";
import { useSugerirCandidatos } from "@/features/tesoreria/hooks";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import type { VinculoPdfMovimiento } from "./useVinculosPdfPorMovimiento";

export function useRevisionPago(movimiento: MovimientoBBVA | null, vinculo?: VinculoPdfMovimiento) {
  const [revisarPago, mostrarPago] = useState<string | null>(null);
  const cargoDirecto = !!vinculo?.directo;
  const mostrarCandidatos = !cargoDirecto || movimiento?.id === revisarPago;
  const consulta = useSugerirCandidatos(!mostrarCandidatos || movimiento?.traspaso_id ? null : movimiento);
  const alternar = () => mostrarPago(mostrarCandidatos ? null : movimiento?.id ?? null);
  return { cargoDirecto, mostrarCandidatos, alternar, consulta };
}
