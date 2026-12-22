/**
 * Hook para carga y procesamiento por IA de facturas PDF de proveedores
 * internacionales. Espejo de `useCargaCfdi` pero contra `parse-invoice-pdf`.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { parsePdfInvoice } from "@/features/cxp/services/parsePdfInvoice";
import { CfdiUploadError } from "@/features/cxp/services/parseCfdi";
import type { CfdiParsedResponse } from "@/features/cxp/services";
import { notifyError } from "@/lib/ui/appFeedback";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { AUTH_ERROR_MESSAGES } from "@/constants/authMessages";

interface Args {
  categorias: { id: string; nombre: string }[];
  onParsed: (data: CfdiParsedResponse, files: { pdf: File }) => void | Promise<void | boolean>;
}

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const CLIENT_TIMEOUT_MS = 60_000;

export function useCargaPdfIa({ categorias, onParsed }: Args) {
  const { organizationId } = useOrgActiva();
  const [pdf, setPdfState] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);

  const flight = useRef<AbortController | null>(null);
  const cancel = useCallback(() => {
    flight.current?.abort();
    flight.current = null;
  }, []);
  const setPdf = useCallback((file: File | null) => {
    cancel();
    setLoading(false);
    setPdfState(file);
  }, [cancel]);
  const reset = useCallback(() => setPdf(null), [setPdf]);
  const prevScope = useRef(organizationId);
  useLayoutEffect(() => {
    if (prevScope.current !== organizationId) {
      prevScope.current = organizationId;
      reset();
    }
    return cancel;
  }, [cancel, reset, organizationId]);

  const handlePdf = useCallback((f: File | null) => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      notifyError(undefined, {
        title: "El archivo debe ser un PDF",
        method: "FEATURES_CXP_HOOKS_USECARGAPDFIA_MIME",
      });
      return;
    }
    if (f.size > MAX_PDF_BYTES) {
      notifyError(undefined, {
        title: "El PDF excede 10 MB",
        method: "FEATURES_CXP_HOOKS_USECARGAPDFIA_SIZE",
      });
      return;
    }
    setPdf(f);
  }, [setPdf]);

  const procesar = useCallback(async () => {
    if (!pdf || !organizationId || flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    setLoading(true);
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("CLIENT_TIMEOUT"));
          controller.abort();
        }, CLIENT_TIMEOUT_MS);
      });
      const data = await Promise.race([parsePdfInvoice(pdf, categorias, organizationId, controller.signal), timeoutPromise]);
      clearTimeout(timeoutId);
      if (flight.current !== controller) return;
      const consumerResult = await onParsed(data, { pdf });
      if (flight.current === controller && consumerResult !== false) {
        notifySuccess(undefined, { title: "Factura procesada por IA — revisa los datos antes de guardar" });
      }
    } catch (e) {
      if (flight.current !== controller) return;
      const msg = e instanceof Error ? e.message : "Error procesando PDF";
      const isTimeout = msg === "CLIENT_TIMEOUT";
      const isAuthMessage = msg === AUTH_ERROR_MESSAGES.sessionRefreshFailed || msg === AUTH_ERROR_MESSAGES.sessionRequired("procesar la factura PDF");
      const description = isTimeout
        ? "La IA tardó demasiado en procesar el PDF. Inténtalo de nuevo o usa Captura manual."
        : e instanceof CfdiUploadError || isAuthMessage ? msg : "Intenta de nuevo o usa Captura manual. Puedes compartir el JSON de diagnóstico con soporte.";
      notifyError(undefined, {
        title: "No se pudo leer la factura PDF",
        description,
        error: e,
        context: e instanceof CfdiUploadError ? { ...e.context } as Record<string, unknown> : { pdfName: pdf.name, pdfSize: pdf.size },
        method: "FEATURES_CXP_HOOKS_USECARGAPDFIA_ERR",
      });
    } finally {
      clearTimeout(timeoutId);
      if (flight.current === controller) {
        flight.current = null;
        setLoading(false);
      }
    }
  }, [pdf, categorias, onParsed, organizationId]);

  return { pdf, loading, setPdf, reset, handlePdf, procesar };
}
