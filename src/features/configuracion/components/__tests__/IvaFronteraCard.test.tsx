import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import IvaFronteraCard from "../IvaFronteraCard";

const mocks = vi.hoisted(() => ({
  canEmitirFactura: true,
  habilitada: false,
  mutate: vi.fn(),
}));

vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canEmitirFactura: mocks.canEmitirFactura }),
}));
vi.mock("@/features/configuracion/hooks/useIvaFrontera", () => ({
  useIvaFronteraHabilitada: () => mocks.habilitada,
}));
vi.mock("@/features/configuracion/hooks/useConfiguracion", () => ({
  useUpdateConfiguracion: () => ({ mutate: mocks.mutate, isPending: false }),
}));

beforeEach(() => {
  mocks.canEmitirFactura = true;
  mocks.habilitada = false;
  mocks.mutate.mockClear();
});

describe("IvaFronteraCard", () => {
  it("no renderiza si el usuario no puede emitir facturas", () => {
    mocks.canEmitirFactura = false;
    const { container } = render(<IvaFronteraCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it("permite alternar la configuración cuando tiene permiso", () => {
    render(<IvaFronteraCard />);
    fireEvent.click(screen.getByRole("switch", { name: /IVA 8%/i }));
    expect(mocks.mutate).toHaveBeenCalledWith([
      expect.objectContaining({ valor: true }),
    ]);
  });
});
