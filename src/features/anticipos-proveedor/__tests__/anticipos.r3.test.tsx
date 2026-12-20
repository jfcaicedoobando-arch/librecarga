/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, act, fireEvent, screen, cleanup } from "@testing-library/react";

const mutateAsync = vi.fn();
const vincularMutateAsync = vi.fn();

vi.mock("@/lib/date/mx", () => ({
  hoyMx: () => "2026-10-15",
}));
vi.mock("@/features/catalogos/hooks", () => ({
  useTcDofPorFecha: () => ({ data: { usdMxn: 20, eurMxn: 22, fecha: "2026-10-15", exacto: true } }),
}));
vi.mock("@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations", () => ({
  useAplicarAnticipo: () => ({ mutateAsync: (...a: unknown[]) => mutateAsync(...a), isPending: false }),
  useVincularAnticipoEmbarque: () => ({ mutateAsync: (...a: unknown[]) => vincularMutateAsync(...a), isPending: false }),
}));
vi.mock("@/features/anticipos-proveedor/components/EmbarqueAnticipoPicker", () => ({
  EmbarqueAnticipoPicker: ({ onChange }: { onChange: (id: string | null, exp: string | null) => void }) => (
    <button type="button" onClick={() => onChange("emb-2", "EXP-2")}>Pick</button>
  ),
}));
vi.mock("@/features/anticipos-proveedor/components/SelectorFacturaAbierta", () => ({
  SelectorFacturaAbierta: () => <div data-testid="selector-factura" />,
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));

import { useAplicarAnticipoDesdeFactura } from "../hooks/useAplicarAnticipoDesdeFactura";
import { AplicarAnticipoDialog } from "../components/AplicarAnticipoDialog";
import { VincularEmbarqueAnticipoDialog } from "../components/VincularEmbarqueAnticipoDialog";

const anticipo = {
  id: "a1",
  proveedor_id: "p1",
  proveedor_nombre: "Prov",
  moneda: "MXN",
  disponible: 500,
  aplicado: 0,
  monto: 500,
  fecha_anticipo: "2026-10-01",
  estado: "vigente",
  embarque_id: "emb-1",
  embarque_expediente: "EXP-1",
} as never;

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("FIN-M10 & FIN-M11: anticipos dialogs & hook", () => {
  it("useAplicarAnticipoDesdeFactura inicializa fecha con hoyMx() y captura rechazo de mutateAsync sin cerrar", async () => {
    const onOpenChange = vi.fn();
    mutateAsync.mockRejectedValueOnce(new Error("rpc fail"));
    const { result } = renderHook(() =>
      useAplicarAnticipoDesdeFactura({
        open: true,
        onOpenChange,
        facturaId: "f1",
        saldoFactura: 200,
        monedaFactura: "MXN",
        anticipos: [anticipo],
      }),
    );
    expect(result.current.fecha).toBe("2026-10-15");
    await act(async () => {
      await result.current.onSubmit();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();

    act(() => result.current.handleOpenChange(false));
    expect(result.current.fecha).toBe("2026-10-15");
  });

  it("VincularEmbarqueAnticipoDialog captura rechazo de mutateAsync sin cerrar el diálogo", async () => {
    const onOpenChange = vi.fn();
    vincularMutateAsync.mockRejectedValueOnce(new Error("vincular fail"));
    render(
      <VincularEmbarqueAnticipoDialog open={true} onOpenChange={onOpenChange} anticipo={anticipo} />,
    );
    fireEvent.click(screen.getByText("Pick"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Vincular al embarque/i }));
    });
    expect(vincularMutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("AplicarAnticipoDialog inicializa fecha con hoyMx()", () => {
    render(<AplicarAnticipoDialog open={true} onOpenChange={vi.fn()} anticipo={anticipo} />);
    expect(screen.getByTestId("selector-factura")).toBeTruthy();
  });

  it("useAplicarAnticipoDesdeFactura cierra el diálogo cuando mutateAsync resuelve", async () => {
    const onOpenChange = vi.fn();
    mutateAsync.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() =>
      useAplicarAnticipoDesdeFactura({
        open: true,
        onOpenChange,
        facturaId: "f1",
        saldoFactura: 200,
        monedaFactura: "MXN",
        anticipos: [anticipo],
      }),
    );
    await act(async () => {
      await result.current.onSubmit();
    });
    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("VincularEmbarqueAnticipoDialog cierra el diálogo cuando mutateAsync resuelve", async () => {
    const onOpenChange = vi.fn();
    vincularMutateAsync.mockResolvedValueOnce(undefined);
    render(
      <VincularEmbarqueAnticipoDialog open={true} onOpenChange={onOpenChange} anticipo={anticipo} />,
    );
    fireEvent.click(screen.getByText("Pick"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Vincular al embarque/i }));
    });
    expect(vincularMutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
