import { useEffect, useMemo, useState } from "react";
import { compararTextoPdf } from "../../../../supabase/functions/parse-bank-statement/cotejoTextoPdf.ts";
import type { LecturaPdf } from "../domain/estadoPdf";
import { cotejarOriginal, type TextoOriginal } from "../services/cotejoOriginal";
import type { EstadoPdf } from "../services/estadoPdf";

export function useCotejoTextoPdf(cuenta: string, estado: EstadoPdf, datos: LecturaPdf) {
  const { id, version, support } = estado;
  const key = JSON.stringify([cuenta, id, version, support]);
  const [consulta, mostrar] = useState<{ key: string; valor: TextoOriginal }>();
  const [excepcion, autorizar] = useState<LecturaPdf | null>(null);
  const disponible = typeof Worker !== "undefined" && !!globalThis.crypto?.subtle;
  useEffect(() => {
    if (!disponible) return;
    const control = new AbortController();
    void cotejarOriginal(cuenta, id, support, control.signal).then((valor) => {
      if (!control.signal.aborted) mostrar({ key, valor });
    });
    return () => control.abort();
  }, [cuenta, id, key, support, disponible]);
  const evidencia = !disponible ? "no-comparable" : consulta?.key === key ? consulta.valor : undefined;
  const cotejo = useMemo(() => typeof evidencia === "object" ? compararTextoPdf(evidencia, datos) : null, [evidencia, datos]);
  // Una modificación de cualquier campo invalida el visto bueno, incluso si el usuario vuelve al valor inicial.
  const revisado = excepcion === datos;
  const bloqueado = !evidencia || evidencia === "no-verificado" || (!!cotejo?.diferencias.length && !revisado);
  return { evidencia, cotejo, bloqueado, revisado, revisar: (acepta: boolean) => autorizar(acepta ? datos : null) };
}