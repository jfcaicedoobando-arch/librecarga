import { useState } from "react";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { COTIZACION_FORM_DEFAULTS, type CotizacionFormValues, type FilaCostoLocal } from "@/features/cotizacion/types";
import { NOTA_AUTO_ALMACENAJE } from "@/features/cotizacion/domain/buildCostosAlmacenaje";
import AvisoCostosDesactualizados from "@/features/cotizacion/components/AvisoCostosDesactualizados";

vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: "org-1" }) }));
vi.mock("@/features/configuracion/hooks/useConfiguracion", () => ({
  useConfigValue: (_s: string, _k: string, def: number) => def,
}));
vi.mock("@/features/cotizacion/hooks/useTarifaVinculada", () => ({
  useTarifaVinculada: () => ({ data: undefined }),
}));
vi.mock("@/features/proveedor/hooks/useProveedores", () => ({
  useProveedoresLite: () => ({ data: [] }),
}));
vi.mock("@/features/cotizacion/hooks/wizard/useTarifaAlmacenaje", () => ({
  useTarifaAlmacenaje: (id: string | null) => ({
    data: id ? {
      id, flete_base: 100, minimo: null, moneda: "MXN",
      almacenaje_unidad_cobro: "m³", almacenaje_periodicidad: "Diaria",
      proveedor: { nombre: "Bodega Uno" },
    } : undefined,
  }),
}));
vi.mock("@/features/costeo/services/topTarifas", () => ({
  fetchRecargosDeTarifa: vi.fn().mockResolvedValue([]),
}));

import { useCostosAutoSync } from "../useCostosAutoSync";

describe("useCostosAutoSync · almacenaje (OPS-H3)", () => {
  it("detecta desajuste de almacenaje y recalcula sólo las filas automáticas", async () => {
    const manual: FilaCostoLocal = {
      concepto: "Maniobra manual", moneda: "MXN", proveedor: "P",
      cantidad: 1, costo_unitario: 500, precio_venta: 600, unidad_medida: "embarque", notas: "Manual",
    };
    const autoVieja: FilaCostoLocal = {
      concepto: "Almacenaje · m³", moneda: "MXN", proveedor: "Bodega Uno",
      cantidad: 2, costo_unitario: 100, precio_venta: 115, unidad_medida: "m³",
      aplica_iva: true, notas: NOTA_AUTO_ALMACENAJE, costeo_tarifa_id: "t-alm",
    };
    const QueryWrapper = createWrapper();
    function FormWrapper({ children }: { children: React.ReactNode }) {
      const form = useForm<CotizacionFormValues>({
        defaultValues: {
          ...COTIZACION_FORM_DEFAULTS,
          modo: "Almacenaje",
          almacenajeTarifaId: "t-alm",
          almacenajeFechaIngreso: "2027-01-01",
          almacenajeFechaSalida: "2027-01-03",
          almacenajeCantidad: 2.5,
        },
      });
      return (
        <QueryWrapper>
          <FormProvider {...form}>{children}</FormProvider>
        </QueryWrapper>
      );
    }
    const { result } = renderHook(
      () => {
        const [filas, setFilas] = useState<FilaCostoLocal[]>([manual, autoVieja]);
        const sync = useCostosAutoSync({ filas, setFilas, precargar: true });
        return { filas, sync };
      },
      { wrapper: FormWrapper },
    );

    await waitFor(() => expect(result.current.sync.desajuste).toBe("almacenaje"));
    act(() => { result.current.sync.recalcular(); });
    await waitFor(() => expect(result.current.sync.desajuste).toBeNull());
    expect(result.current.filas).toHaveLength(2);
    expect(result.current.filas[0].concepto).toBe("Maniobra manual");
    expect(result.current.filas[1].cantidad).toBe(7.5);
  });

  it("AvisoCostosDesactualizados muestra etiqueta y botón para almacenaje", () => {
    render(<AvisoCostosDesactualizados desajuste="almacenaje" onRecalcular={vi.fn()} />);
    expect(screen.getByRole("button", { name: /Recalcular almacenaje/i })).toBeInTheDocument();
  });
});
