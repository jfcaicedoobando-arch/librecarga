/**
 * Hook: lee los umbrales de varianza de reconciliación desde la
 * configuración por organización. Cae a UMBRALES_DEFAULT si no hay valores.
 */
import { useConfigValue } from "@/features/configuracion/hooks/useConfiguracion";
import { UMBRALES_DEFAULT, type UmbralesVarianza } from "@/lib/domain/versionadoCotizacion";

function umbralValido(valor: unknown, porDefecto: number): number {
  if (typeof valor !== "number" && (typeof valor !== "string" || valor.trim() === "")) return porDefecto;
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 ? numero : porDefecto;
}

export function useUmbralesReconciliacion(): UmbralesVarianza {
  const alerta = useConfigValue<number>(
    "operaciones",
    "reconciliacion_varianza_alerta_pct",
    UMBRALES_DEFAULT.alerta_pct,
  );
  const critica = useConfigValue<number>(
    "operaciones",
    "reconciliacion_varianza_critica_pct",
    UMBRALES_DEFAULT.critica_pct,
  );
  return {
    alerta_pct: umbralValido(alerta, UMBRALES_DEFAULT.alerta_pct),
    critica_pct: umbralValido(critica, UMBRALES_DEFAULT.critica_pct),
  };
}
