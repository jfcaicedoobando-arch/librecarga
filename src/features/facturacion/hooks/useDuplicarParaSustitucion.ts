import { useCallback, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { duplicarFacturaParaSustitucion } from "@/features/facturacion/services/facturapi";
import { listarSustitutas } from "@/features/facturacion/services/sustitutasDeFactura";
import { writePersisted } from "@/features/facturacion/services/sustitucionPersistence";
import { facturacion, facturas } from "@/features/facturacion/queryKeys";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/ui/appFeedback";

interface ScopeToken {
  facturaId: string | undefined;
  open: boolean;
}

interface UseDuplicarParaSustitucionOptions {
  facturaId: string | null;
  scope: ScopeToken;
  capturar: () => () => boolean;
  onDuplicada: (nuevaId: string) => void;
}

interface DuplicarVars {
  targetId: string;
  scopeToken: ScopeToken;
  vigente: () => boolean;
}

type DuplicarResultado =
  | { kind: "created"; id: string }
  | { kind: "existing"; id: string }
  | { kind: "stale" };

async function buscarSustitutaExistente(
  targetId: string,
  vigente: () => boolean,
): Promise<DuplicarResultado | null> {
  try {
    if (!vigente()) return { kind: "stale" };
    const [existente] = await listarSustitutas(targetId);
    if (!vigente()) return { kind: "stale" };
    if (!existente) return null;
    return { kind: "existing", id: existente.id };
  } catch (lookupErr) {
    reportCaughtError(lookupErr, { feature: "facturacion", op: "listar_sustitutas_fallback" }, { facturaId: targetId });
    return null;
  }
}

export function useDuplicarParaSustitucion({
  facturaId,
  scope,
  capturar,
  onDuplicada,
}: UseDuplicarParaSustitucionOptions) {
  const qc = useQueryClient();
  const [duplicandoEn, setDuplicandoEn] = useState<ScopeToken | null>(null);

  const mutation = useMutation<DuplicarResultado, unknown, DuplicarVars>({
    mutationFn: async ({ targetId, vigente }) => {
      try {
        const id = await duplicarFacturaParaSustitucion(targetId);
        return { kind: "created", id };
      } catch (err) {
        if (!vigente()) return { kind: "stale" };
        const msg = err instanceof Error ? err.message : "";
        if (msg.includes("factura_ya_sustituida")) {
          const fallback = await buscarSustitutaExistente(targetId, vigente);
          if (fallback) return fallback;
        }
        throw err;
      }
    },
    onSuccess: (resultado, { targetId, vigente }) => {
      if (resultado.kind === "stale" || !vigente()) return;
      writePersisted(targetId, resultado.id);
      qc.invalidateQueries({ queryKey: facturas.all });
      qc.invalidateQueries({ queryKey: facturacion.bandejaPrefix() });
      if (resultado.kind === "existing") {
        notifyInfo(undefined, { title: "Esta factura ya tiene un borrador sustituto. Te llevamos a él." });
      } else {
        notifySuccess(undefined, { title: "Borrador sustituto creado" });
      }
      onDuplicada(resultado.id);
    },
    onError: (err, { targetId, vigente }) => {
      if (!vigente()) return;
      reportCaughtError(err, { feature: "facturacion", op: "duplicar_para_sustitucion" }, { facturaId: targetId });
      notifyError(undefined, {
        title: "No se pudo duplicar",
        error: err as Error,
        method: "FEATURES_FACTURACION_DIALOG_SUSTITUIR_1",
      });
    },
    onSettled: (_data, _err, { scopeToken, vigente }) => {
      if (vigente()) {
        setDuplicandoEn((actual) => (actual === scopeToken ? null : actual));
      }
    },
  });

  const { mutate } = mutation;
  const duplicando = duplicandoEn === scope;

  const duplicar = useCallback(() => {
    if (!facturaId) return;
    const vigente = capturar();
    if (!vigente() || duplicandoEn === scope) return;
    setDuplicandoEn(scope);
    mutate({ targetId: facturaId, scopeToken: scope, vigente });
  }, [facturaId, capturar, duplicandoEn, scope, mutate]);

  return { duplicar, duplicando };
}
