/**
 * Hook que encapsula la lógica de "conciliar exactos" (auto-matching)
 * de la pantalla de conciliación bancaria. Extraído de
 * `TesoreriaConciliacion` para bajar su complejidad ciclomática.
 */
import { useRef, useState } from "react";
import { notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { monedaDeCuenta, sugerirCandidatosDetalle } from "@/features/tesoreria/services/sugerirCandidatos";
import { encontrarCandidatosExactos, seleccionarMatchUnico } from "@/features/tesoreria/domain/conciliacionMatcher";

import type { MovimientoBBVA } from "@/features/tesoreria/services";

interface ConciliarPagoInput {
  movId: string;
  tipo: "cxc" | "cxp";
  pagoId: string;
}

export function useAutoConciliarExactos(
  movs: MovimientoBBVA[],
  conciliarPagoAsync: (input: ConciliarPagoInput) => Promise<unknown>,
) {
  const [isAutoConciliando, setIsAutoConciliando] = useState(false);
  const runningRef = useRef(false);

  const handleConciliarExactos = async () => {
    if (runningRef.current || !movs.length) return;
    runningRef.current = true;
    setIsAutoConciliando(true);
    let conciliados = 0;
    let revision = 0;

    try {
      const pendientes = movs.filter((m) => m.estado_conciliacion === "Pendiente");

      // Alcance de una sola ejecución. Una lectura fallida también queda cerrada.
      const monedas = new Map<string, ReturnType<typeof monedaDeCuenta>>();
      for (const m of pendientes) {
        try {
          const cuenta = m.cuenta_bancaria_id;
          if (!cuenta) { revision++; continue; }
          const lectura = monedas.get(cuenta) ?? monedaDeCuenta(cuenta);
          monedas.set(cuenta, lectura);
          const moneda = await lectura;
          if (!moneda) { revision++; continue; }
          const { candidatos, truncado } = await sugerirCandidatosDetalle(m, moneda);
          const exactos = encontrarCandidatosExactos(m, candidatos);
          // MNY: con la lista recortada por el tope puede existir otra
          // coincidencia exacta que no se leyó; la unicidad NO está comprobada,
          // así que se manda a revisión manual en vez de conciliar a ciegas.
          const unico = truncado ? null : seleccionarMatchUnico(exactos);

          if (unico) {
            // Usamos mutateAsync para esperar el resultado antes de contar éxito
            await conciliarPagoAsync({
              movId: m.id,
              tipo: unico.tipo,
              pagoId: unico.pago_id,
            });
            conciliados++;
          } else {
            revision++;
          }
        } catch {
          // Falló el guard o la red, cuenta como revisión
          revision++;
        }
      }

      if (conciliados > 0) {
        notifySuccess(undefined, {
          title: `${conciliados} movimientos conciliados automáticamente`,
          description: revision > 0 ? `${revision} requieren revisión manual` : undefined,
        });
      } else if (revision > 0) {
        notifyWarning(undefined, {
          title: "No se conciliaron movimientos automáticamente",
          description: `${revision} movimientos pendientes requieren revisión`,
        });
      }
    } finally {
      runningRef.current = false;
      setIsAutoConciliando(false);
    }
  };

  return { isAutoConciliando, handleConciliarExactos };
}
