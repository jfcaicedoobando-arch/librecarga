import { fireEvent, render, screen } from "@testing-library/react";
import { FormProvider } from "react-hook-form";
import { expect, it, vi } from "vitest";
import { makeCotizacionRow } from "@/test/fixtures/cotizacionFactory";
import { useCotizacionWizardForm } from "@/features/cotizacion/hooks/wizard/useCotizacionWizardForm";
import PasoDatosGenerales from "../PasoDatosGenerales";

vi.mock("@/features/catalogos/hooks/useTasaIVA", () => ({ useTasaIVA: () => 0.16 }));
vi.mock("@/features/catalogos/hooks", () => ({ useTcDofPorFecha: () => ({ data: undefined, isFetching: false }) }));
vi.mock("@/features/cotizacion/hooks/wizard/useInvalidarTarifaAutomatica", () => ({ useInvalidarTarifaAutomatica: vi.fn() }));
vi.mock("@/features/cotizacion/hooks/wizard/useCambiarTipoEmbarque", () => ({ useCambiarTipoEmbarque: () => vi.fn() }));
vi.mock("@/features/cotizacion/hooks/wizard/usePaso1Handlers", () => ({ usePaso1Handlers: () => ({}) }));
vi.mock("@/features/cotizacion/components/SeccionDestinatario", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionDatosGeneralesCotizacion", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionRutaCotizacion", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionMercanciaMaritimaFCL", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionMercanciaMaritimaLCL", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionMercanciaAerea", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionMercanciaGeneral", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/TarifaVinculadaPanel", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionFleteManualLCL", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/SeccionCondicionesComerciales", () => ({ default: () => null }));
vi.mock("@/features/cotizacion/components/wizard/AvisoIncotermCIF", () => ({ default: () => null }));

function Formulario({ modo }: { modo: "Marítimo" | "Aéreo" }) {
  const w = useCotizacionWizardForm({
    navigate: vi.fn(), toast: vi.fn(), userEmail: "", clientes: [],
    initialData: makeCotizacionRow({ modo, tipo_embarque: "FCL", num_contenedores: 1 }),
    mutations: {
      crearCotizacion: { mutateAsync: vi.fn(), isPending: false },
      updateCotizacion: { mutateAsync: vi.fn(), isPending: false },
      upsertCostos: { mutateAsync: vi.fn(), isPending: false }, registrarActividad: { mutate: vi.fn() },
    },
  });
  return (
    <FormProvider {...w.form}>
      <PasoDatosGenerales w={w} clientes={[]} onTarifaAplicada={vi.fn()} />
    </FormProvider>
  );
}

it("conserva la cantidad tecleada en marítimo FCL y no la solicita en aéreo", () => {
  const { unmount } = render(<Formulario modo="Marítimo" />);
  const cantidad = screen.getByLabelText("Número de contenedores");
  fireEvent.change(cantidad, { target: { value: "3" } });
  expect(cantidad).toHaveValue(3);
  unmount();
  render(<Formulario modo="Aéreo" />);
  expect(screen.queryByLabelText("Número de contenedores")).not.toBeInTheDocument();
});
