import { useCallback, useEffect, useRef, useState } from "react";
import type { AjustePropuesto } from "@/features/cxp/services/crearAjustesFacturaProveedor";

export interface AjustesGrapaPropuesta {
  ajustes: AjustePropuesto[];
  moneda: string;
}

/** Estado y promesa modal para confirmar ajustes contables sin window.confirm. */
export function useConfirmarAjustesGrapaDialog() {
  const [propuesta, setPropuesta] = useState<AjustesGrapaPropuesta | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const solicitarConfirmacion = useCallback(
    (ajustes: AjustePropuesto[], moneda: string) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setPropuesta({ ajustes, moneda });
      }),
    [],
  );

  const responder = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setPropuesta(null);
  }, []);

  useEffect(() => () => {
    resolver.current?.(false);
    resolver.current = null;
  }, []);

  return { propuesta, solicitarConfirmacion, responder };
}
