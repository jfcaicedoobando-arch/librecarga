import { useCallback, useEffect, useRef, useState } from "react";
import type { PropuestaRevisionFiscalEmbarque } from "../services/evaluacionFiscalEmbarque";

/** Coordina confirmaciones modales asíncronas (revisión fiscal y margen bajo) sin window.confirm. */
export function useConfirmacionesGuardarEmbarque(id: string | undefined) {
  const [revisionFiscal, setRevisionFiscal] = useState<PropuestaRevisionFiscalEmbarque | null>(null);
  const resolverRevision = useRef<((motivo: string | null) => void) | null>(null);

  const [margenConfirmacion, setMargenConfirmacion] = useState<string | null>(null);
  const resolverMargen = useRef<((ok: boolean) => void) | null>(null);

  const responderRevisionFiscal = useCallback((motivo: string | null) => {
    resolverRevision.current?.(motivo);
    resolverRevision.current = null;
    setRevisionFiscal(null);
  }, []);

  const responderMargenConfirmacion = useCallback((ok: boolean) => {
    resolverMargen.current?.(ok);
    resolverMargen.current = null;
    setMargenConfirmacion(null);
  }, []);

  const solicitarRevisionFiscal = useCallback(
    (propuesta: PropuestaRevisionFiscalEmbarque) =>
      new Promise<string | null>((resolve) => {
        resolverRevision.current = resolve;
        setRevisionFiscal(propuesta);
      }),
    [],
  );

  const confirmarMargen = useCallback(
    (mensaje: string) =>
      new Promise<boolean>((resolve) => {
        resolverMargen.current = resolve;
        setMargenConfirmacion(mensaje);
      }),
    [],
  );

  const limpiar = useCallback(() => {
    setRevisionFiscal(null);
    setMargenConfirmacion(null);
  }, []);

  useEffect(() => () => {
    resolverRevision.current?.(null);
    resolverRevision.current = null;
    resolverMargen.current?.(false);
    resolverMargen.current = null;
  }, [id]);

  return {
    revisionFiscal,
    responderRevisionFiscal,
    solicitarRevisionFiscal,
    margenConfirmacion,
    responderMargenConfirmacion,
    confirmarMargen,
    limpiar,
  };
}
