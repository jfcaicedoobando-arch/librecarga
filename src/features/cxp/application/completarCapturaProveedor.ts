import type { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import {
  aprenderAliasProveedorSafe, persistirConceptosCfdiSafe, uploadCfdiSafe, vincularSafe,
  type VincularSafeResult,
} from "../hooks/useNuevaFacturaProveedorForm.sideEffects";

type Paso = "adjuntos" | "conceptos" | "vinculación de costos";

export interface CapturaPendiente {
  facturaId: string;
  pendientes: () => Paso[];
  reintentar: () => Promise<boolean>;
}

type Params = Parameters<typeof vincularSafe>[0]
  & Parameters<typeof aprenderAliasProveedorSafe>[0]
  & Pick<Parameters<typeof persistirConceptosCfdiSafe>[0], "conceptos">
  & { scope: ReturnType<typeof captureAuthOperationScope>; alCompletar: (r: VincularSafeResult) => void };

export function completarCapturaProveedor(p: Params): CapturaPendiente {
  const { facturaId, scope, alCompletar, ...datos } = p;
  const pendientes = new Set<Paso>(["adjuntos", "conceptos", "vinculación de costos"]);
  const clientRequestId = crypto.randomUUID();
  let vinculo: VincularSafeResult = {};
  let terminado = false;

  const pasos: Record<Paso, () => Promise<boolean>> = {
    adjuntos: async () => (await uploadCfdiSafe({ ...datos, facturaId })) !== false,
    conceptos: async () => (await persistirConceptosCfdiSafe({ ...datos, facturaId })) !== false,
    "vinculación de costos": async () => {
      vinculo = await vincularSafe({ ...datos, facturaId, clientRequestId }) ?? {};
      return !vinculo.vinculoFallido;
    },
  };

  return {
    facturaId,
    pendientes: () => [...pendientes],
    async reintentar() {
      if (terminado) return scope.isCurrent();
      for (const paso of pendientes) {
        if (!scope.isCurrent()) return false;
        if (await pasos[paso]()) pendientes.delete(paso);
      }
      if (pendientes.size || !scope.isCurrent()) return false;
      terminado = true;
      void aprenderAliasProveedorSafe(datos);
      alCompletar(vinculo);
      return true;
    },
  };
}
