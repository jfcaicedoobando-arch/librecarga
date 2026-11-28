import { useRef, useState } from "react";
import type { CapturaPendiente } from "../application/completarCapturaProveedor";

export function useCapturaProveedorPendiente() {
  const enCurso = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [capturaPendiente, setCapturaPendiente] = useState<CapturaPendiente | null>(null);

  async function enviar(iniciar: () => Promise<void>, completar: (id: string) => Promise<void>) {
    if (enCurso.current) return;
    enCurso.current = true;
    setEnviando(true);
    try {
      if (!capturaPendiente) await iniciar();
      else if (await capturaPendiente.reintentar()) {
        setCapturaPendiente(null);
        await completar(capturaPendiente.facturaId);
      }
    } finally {
      enCurso.current = false;
      setEnviando(false);
    }
  }

  return { capturaPendiente, setCapturaPendiente, enviando, enviar };
}
