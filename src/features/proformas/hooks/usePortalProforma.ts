/**
 * Hook: portal público de proformas. Sin auth.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchPortalProforma,
  responderPortalProforma,
  type PortalProformaResponse,
} from "@/features/proformas/services/portalPublico";

interface State {
  loading: boolean;
  error: string | null;
  data: PortalProformaResponse | null;
}

export function usePortalProforma(token: string | undefined) {
  const [state, setState] = useState<State>({ loading: true, error: null, data: null });
  const [submitting, setSubmitting] = useState(false);
  const requestIdRef = useRef(0);
  const aliveRef = useRef(true);
  const submittingRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const cargar = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    if (!token) {
      if (aliveRef.current && reqId === requestIdRef.current) {
        setState({
          loading: false,
          error: null,
          data: { estado_link: "token_invalido", proforma: null, conceptos: [] },
        });
      }
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fetchPortalProforma(token);
      if (!aliveRef.current || reqId !== requestIdRef.current) return;
      setState({ loading: false, error: null, data });
    } catch (e) {
      if (!aliveRef.current || reqId !== requestIdRef.current) return;
      setState({ loading: false, error: (e as Error).message, data: null });
    }
  }, [token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const responder = useCallback(
    async (respuesta: "aceptada" | "rechazada", motivo: string) => {
      if (!token) throw new Error("Enlace inválido");
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      try {
        await responderPortalProforma(token, respuesta, motivo);
        await cargar();
      } finally {
        submittingRef.current = false;
        if (aliveRef.current) setSubmitting(false);
      }
    },
    [token, cargar],
  );

  return { ...state, submitting, responder, recargar: cargar };
}
