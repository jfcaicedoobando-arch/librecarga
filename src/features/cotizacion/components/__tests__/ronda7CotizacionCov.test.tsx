import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import type { CotizacionListItem } from "@/features/cotizacion/hooks";
import { FolioCotizacionCell } from "../columnsParts/folioCell";
import BannerOverride from "../seccionRuta/BannerOverride";
import { TarifaVinculadaEstadoConsulta } from "../TarifaVinculadaEstadoConsulta";
import Paso1ProgressSidebar from "../wizard/Paso1ProgressSidebar";
import { DimensionesAereasTable } from "../seccionMercancia/DimensionesAereasTable";
import { DimensionesLCLTable } from "../seccionMercancia/DimensionesLCLTable";
import SeccionFleteManualLCL from "../SeccionFleteManualLCL";
import SeccionMercanciaAerea from "../SeccionMercanciaAerea";
import SeccionMercanciaMaritimaLCL from "../SeccionMercanciaMaritimaLCL";

vi.mock("@/features/cotizacion/hooks/usePaso1SectionStatus", () => ({
  usePaso1SectionStatus: () => ({
    cliente: true, operacion: false, ruta: false,
    mercancia: false, tarifa: false, condiciones: false, cierre: false,
  }),
}));
vi.mock("@/features/cotizacion/hooks/usePaso1ProgressNavigation", () => ({
  usePaso1ProgressNavigation: () => ({
    activeId: "seccion-cliente", asideRef: { current: null }, availableHeight: null, navigateTo: vi.fn(),
  }),
}));
vi.mock("@/features/proveedor/hooks/useProveedores", () => ({
  useProveedoresLite: () => ({ data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));
vi.mock("@/features/configuracion/hooks/useConfiguracion", () => ({
  useConfigValue: () => 0.15,
}));
vi.mock("../SeccionMercanciaWrapper", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function BannerHarness() {
  const ctx = useForm<CotizacionFormValues>({
    defaultValues: { tarifaId: "t-1", tarifaOverride: { rutaTexto: true } } as unknown as CotizacionFormValues,
  });
  return <BannerOverride ctx={ctx} />;
}

function FormHarness({ children }: { children: React.ReactNode }) {
  const form = useForm<CotizacionFormValues>({
    defaultValues: {
      tipoEmbarque: "LCL",
      pesoKg: 1000,
      dimensionesAereas: [{ piezas: 2, alto_cm: 100, largo_cm: 100, ancho_cm: 100, peso_volumetrico_kg: 1234.5 }],
      dimensionesLCL: [{ piezas: 1, alto_cm: 100, largo_cm: 100, ancho_cm: 100, volumen_m3: 1.5 }],
      lclFleteManual: { consolidadorId: null, diasLibresAlmacenaje: 0, tarifaWM: 100, minimo: 0 },
    } as unknown as CotizacionFormValues,
  });
  return <FormProvider {...form}>{children}</FormProvider>;
}

describe("Ronda 7 · cobertura cotizacion", () => {
  it("BannerOverride renderiza Alert con pluralización correcta de campos", () => {
    render(<BannerHarness />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sobrescribiste 1 campo de la tarifa");
  });

  it("TarifaVinculadaEstadoConsulta usa Alert en error y ausencia confirmada", () => {
    const noop = vi.fn();
    const { rerender } = render(
      <TarifaVinculadaEstadoConsulta
        tieneDatos={false} ausenciaConfirmada={false} isLoading={false}
        isFetching={false} isError onRetry={noop} onQuitar={noop}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No pudimos consultar la tarifa vinculada.");

    rerender(
      <TarifaVinculadaEstadoConsulta
        tieneDatos={false} ausenciaConfirmada isLoading={false}
        isFetching={false} isError={false} onRetry={noop} onQuitar={noop}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("La tarifa vinculada no está disponible");
    fireEvent.click(screen.getByRole("button", { name: "Quitar" }));
    expect(noop).toHaveBeenCalledOnce();
  });

  it("Paso1ProgressSidebar expone aria-label en Progress", () => {
    render(<FormHarness><Paso1ProgressSidebar esMaritimo /></FormHarness>);
    expect(screen.getByRole("progressbar", { name: "Avance de las secciones del Paso 1" })).toBeInTheDocument();
  });

  it("DimensionesAereasTable y DimensionesLCLTable formatean números con es-MX y tabular-nums", () => {
    const { unmount } = render(
      <DimensionesAereasTable
        dimensiones={[{ piezas: 1000, alto_cm: 10, largo_cm: 20, ancho_cm: 30, peso_volumetrico_kg: 1234.5 }]}
        totalPiezas={1000}
        pesoFisico={1500}
      />,
    );
    expect(screen.getByText("1,234.50")).toBeVisible();
    expect(screen.getByText("Total piezas: 1,000")).toBeVisible();
    expect(screen.getByText("Peso físico: 1,500 kg")).toBeVisible();
    unmount();

    render(
      <DimensionesLCLTable
        dimensiones={[{ piezas: 1000, alto_cm: 10, largo_cm: 20, ancho_cm: 30, volumen_m3: 1234.5678 }]}
        totalPiezas={1000}
        volumenTotal={1234.5678}
      />,
    );
    expect(screen.getByText("1,234.5678")).toBeVisible();
    expect(screen.getByText("Total piezas: 1,000")).toBeVisible();
  });

  it("SeccionFleteManualLCL, SeccionMercanciaAerea y SeccionMercanciaMaritimaLCL usan formatNumber", () => {
    render(
      <FormHarness>
        <SeccionFleteManualLCL />
        <SeccionMercanciaAerea msdsFile={null} setMsdsFile={vi.fn()} />
        <SeccionMercanciaMaritimaLCL msdsFile={null} setMsdsFile={vi.fn()} />
      </FormHarness>,
    );
    expect(screen.getByText("1,234.50")).toBeVisible();
    expect(screen.getByText("1.5000")).toBeVisible();
    expect(screen.getByText("1.500 m³")).toBeVisible();
  });

  it("FolioCotizacionCell aplica font-mono y tabIndex para acceso por teclado", () => {
    render(
      <TooltipProvider>
        <FolioCotizacionCell cotizacion={{ folio: "COT-2026-0001", modo: "Marítimo" } as CotizacionListItem} />
      </TooltipProvider>,
    );
    const folio = screen.getByText("COT-2026-0001");
    expect(folio).toHaveAttribute("tabindex", "0");
    expect(folio).toHaveClass("font-mono");
  });
});
