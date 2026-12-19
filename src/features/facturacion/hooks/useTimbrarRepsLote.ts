/**
 * Hook de timbrado de REP en lote (bandeja "REP pendientes" y cobro en lote).
 * Timbra en secuencia y devuelve un resumen; los fallos no revierten nada.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { invalidarTrasRep } from "./invalidarRep";
import {
  resumenRepLote,
  timbrarRepsSecuencial,
  type RepLoteResultado,
} from "@/features/facturacion/services/repLote";

export function useTimbrarRepsLote() {
  const qc = useQueryClient();
  const [enProceso, setEnProceso] = useState(false);
  const [progreso, setProgreso] = useState<{ hechos: number; total: number } | null>(null);
  const inFlightRef = useRef(false);

  const timbrar = async (pagoIds: readonly string[]): Promise<RepLoteResultado> => {
    if (inFlightRef.current) return { ok: 0, pendientes: 0, fallos: [] };
    inFlightRef.current = true;
    setEnProceso(true);
    setProgreso({ hechos: 0, total: pagoIds.length });
    try {
      const res = await timbrarRepsSecuencial(pagoIds, (hechos, total) =>
        setProgreso({ hechos, total }),
      );
      const titulo = resumenRepLote(res);
      if (res.fallos.length > 0) {
        notifyWarning(undefined, {
          title: titulo,
          method: "REP_TIMBRADO_LOTE_PARCIAL", context: { fallos: res.fallos },
          description: `Los pagos con error siguen en la bandeja "REP pendientes" para reintentar. Primer error: ${res.fallos[0].mensaje}`,
        });
      } else {
        notifySuccess(undefined, { title: titulo });
      }
      return res;
    } finally {
      inFlightRef.current = false;
      setEnProceso(false);
      setProgreso(null);
      invalidarTrasRep(qc);
      qc.invalidateQueries({ queryKey: queryKeys.facturacion.all });
    }
  };

  return { timbrar, enProceso, progreso };
}
