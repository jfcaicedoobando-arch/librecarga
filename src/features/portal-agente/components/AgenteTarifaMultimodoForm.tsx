/**
 * Wrapper de `NuevaTarifaMultimodoDialog` para el portal del agente.
 * Inyecta `agenteIdFijo`, `agenteNombreFijo` y `organizationIdOverride` desde
 * `useAgenteContext` (el agente no usa OrganizationContext).
 */
import { Plane } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { LoadingState } from "@/components/shared/states/LoadingState";
import { useAgenteContext } from "@/features/portal-agente/hooks";
import { NuevaTarifaMultimodoDialog } from "@/features/costeo";
import type { TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { TarifaMultimodoForm } from "@/features/costeo/domain/tarifaMultimodo";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  inicial?: Partial<TarifaMultimodoForm>;
  recargosIniciales?: TarifaRecargoInput[];
  modo: "crear" | "duplicar";
}

const TITULOS: Record<Props["modo"], string> = {
  crear: "Nueva tarifa aérea o terrestre (queda en borrador)",
  duplicar: "Duplicar tarifa aérea o terrestre (nueva versión en borrador)",
};

export function AgenteTarifaMultimodoForm({ open, onOpenChange, inicial, modo, recargosIniciales }: Props) {
  const contexto = useAgenteContext();
  const ctx = contexto.data;

  if (!ctx) {
    return (
      <FormDialogShell open={open} onOpenChange={onOpenChange} icon={Plane} title={TITULOS[modo]} footer={null}>
        <LoadingState
          label="Consultando tu agencia…"
          error={contexto.isError}
          errorLabel="No pudimos consultar tu agencia."
          onRetry={() => void contexto.refetch()}
        />
      </FormDialogShell>
    );
  }

  return (
    <NuevaTarifaMultimodoDialog
      open={open}
      onOpenChange={onOpenChange}
      inicial={inicial}
      recargosIniciales={recargosIniciales}
      agenteIdFijo={ctx.agenteId}
      agenteNombreFijo={ctx.agenteNombre}
      organizationIdOverride={ctx.organizationId}
      tituloOverride={TITULOS[modo]}
    />
  );
}
