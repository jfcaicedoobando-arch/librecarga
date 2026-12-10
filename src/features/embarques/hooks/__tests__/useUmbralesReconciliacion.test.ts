import { it, vi, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { clasificarVarianza } from "@/lib/domain/versionadoCotizacion";
import { useUmbralesReconciliacion } from "../useUmbralesReconciliacion";

const config = vi.hoisted(() => ({ alerta: null as unknown }));
vi.mock("@/features/configuracion/hooks/useConfiguracion", () => ({
  useConfigValue: (_cat: string, clave: string) => clave.includes("alerta") ? config.alerta : 15,
}));

it.each([[0, 0], ["0", 0], [null, 5], ["", 5], ["invalido", 5], [-1, 5]])(
  "FIN-H06 aplica el umbral capturado %s", (valor, esperado) => {
    config.alerta = valor;
    const { result } = renderHook(useUmbralesReconciliacion);
    expect(result.current.alerta_pct).toBe(esperado);
    expect(clasificarVarianza(2, result.current)).toBe(esperado === 0 ? "alerta" : "dentro_rango");
  },
);
