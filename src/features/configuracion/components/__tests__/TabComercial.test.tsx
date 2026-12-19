import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import TabComercial from "../TabComercial";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  organizationId: "org-1",
  isSuccess: true,
  valorGuardado: 5000000 as number | null,
}));

vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: mocks.organizationId }),
}));
vi.mock("@/features/configuracion/hooks/useConfiguracion", () => ({
  useConfiguracion: () => ({ isSuccess: mocks.isSuccess }),
  useConfigValue: () => mocks.valorGuardado,
  useUpdateConfiguracion: () => ({ mutate: mocks.mutate, isPending: false }),
}));

beforeEach(() => {
  mocks.mutate.mockClear();
  mocks.organizationId = "org-1";
  mocks.isSuccess = true;
  mocks.valorGuardado = 5000000;
});

describe("TabComercial", () => {
  it("sólo limpia la captura en onSuccess al quitar la meta", () => {
    render(<TabComercial />);
    const input = screen.getByRole("spinbutton", { name: /meta mensual/i });
    expect(input).toHaveValue(5000000);

    fireEvent.click(screen.getByRole("button", { name: /quitar meta/i }));
    expect(mocks.mutate).toHaveBeenCalledOnce();
    // Antes de confirmar el servidor, el valor capturado no se borra.
    expect(input).toHaveValue(5000000);

    const [, options] = mocks.mutate.mock.calls[0] as [unknown, { onSuccess: () => void }];
    act(() => { options.onSuccess(); });
    expect(input).toHaveValue(null);
  });
});
