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
import type { Candidato } from "../domain/conciliacionTypes";
import { referenciaUtil } from "../domain/evidenciaConciliacion";
import { admiteAsociacion } from "../domain/alcanceConciliacion";

interface ConciliarPagoInput {
  movId: string;
  tipo: "cxc" | "cxp";
  pagoId: string;
}

function claveMovimiento(m: MovimientoBBVA) {
  return JSON.stringify([m.cuenta_bancaria_id, m.fecha, Number(m.cargo), Number(m.abono)]);
}

// La evidencia descriptiva ordena la revisión manual, nunca autoriza una asignación.
function coincideExacto(mov: MovimientoBBVA, pago: Candidato, moneda: string) {
  if (pago.moneda !== moneda || pago.delta_monto !== 0) return false;
  if (!referenciaUtil(mov.referencia) && !referenciaUtil(pago.referencia)) return true;
  return mov.referencia?.trim().toUpperCase() === pago.referencia.trim().toUpperCase();
}

function contarMovimientos(pendientes: MovimientoBBVA[]) {
  const frecuencias = new Map<string, number>();
  for (const m of pendientes) {
    const clave = claveMovimiento(m);
    frecuencias.set(clave, (frecuencias.get(clave) ?? 0) + 1);
  }
  return frecuencias;
}

export function useAutoConciliarExactos(
  movs: MovimientoBBVA[],
  conciliarPagoAsync: (input: ConciliarPagoInput) => Promise<unknown>,
  vinculos?: ReadonlyMap<string, { directo?: boolean }>,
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
      const pendientes = movs.filter(admiteAsociacion);

      // Dos movimientos indistinguibles compiten por el mismo pago. Nunca
      // asignar por orden de aparición ni repetir la lectura por cada fila.
      const frecuencias = contarMovimientos(pendientes);
      const utilizados = new Set<string>();
      // Alcance de una sola ejecución. Una lectura fallida también queda cerrada.
      const monedas = new Map<string, ReturnType<typeof monedaDeCuenta>>();
      // Conserva las frecuencias originales para no convertir una ambigüedad en coincidencia única.
      const aplicables = pendientes.filter(m => !vinculos?.get(m.id)?.directo);
      revision += pendientes.length - aplicables.length;
      for (const m of aplicables) {
        try {
          const cuenta = m.cuenta_bancaria_id;
          if (!cuenta) { revision++; continue; }
          const lectura = monedas.get(cuenta) ?? monedaDeCuenta(cuenta);
          monedas.set(cuenta, lectura);
          const moneda = await lectura;
          if (!moneda || frecuencias.get(claveMovimiento(m)) !== 1) { revision++; continue; }
          const { candidatos, truncado } = await sugerirCandidatosDetalle(m, moneda);
          const exactos = encontrarCandidatosExactos(m, candidatos);
          // MNY: con la lista recortada por el tope puede existir otra
          // coincidencia exacta que no se leyó; la unicidad NO está comprobada,
          // así que se manda a revisión manual en vez de conciliar a ciegas.
          const unico = truncado ? null : seleccionarMatchUnico(exactos);

          if (unico && coincideExacto(m, unico, moneda) && !utilizados.has(unico.pago_id)) {
            utilizados.add(unico.pago_id);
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
