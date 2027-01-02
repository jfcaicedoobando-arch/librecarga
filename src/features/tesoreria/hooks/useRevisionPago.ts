import { useState } from "react";
import { useSugerirCandidatos } from "@/features/tesoreria/hooks";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import { abonoProtegido } from "../domain/conciliacionPago";
import type { VinculoPdfMovimiento } from "./useVinculosPdfPorMovimiento";

export function useRevisionPago(movimiento: MovimientoBBVA | null, vinculo?: VinculoPdfMovimiento) {
  const [revisarPago, mostrarPago] = useState<string | null>(null);
  const cargoDirecto = !!vinculo?.directo;
  const mostrarCandidatos = !abonoProtegido(movimiento) && (!cargoDirecto || movimiento?.id === revisarPago);
  const solicitar = mostrarCandidatos && !movimiento?.traspaso_id && movimiento?.estado_conciliacion === "Pendiente";
  const consulta = useSugerirCandidatos(solicitar ? movimiento : null);
  const alternar = () => mostrarPago(mostrarCandidatos ? null : movimiento?.id ?? null);
  return { cargoDirecto, mostrarCandidatos, alternar, consulta };
}
