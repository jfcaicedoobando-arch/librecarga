import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmbarqueRow } from "@/features/embarques/hooks";

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn(), ok: vi.fn(), err: vi.fn(), navigate: vi.fn() }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => mocks.navigate,
}));
vi.mock("@/features/embarques/hooks", () => ({
  useDuplicarEmbarque: () => ({ mutateAsync: mocks.mutateAsync, isPending: false }),
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mocks.ok, notifyError: mocks.err }));

import { useDuplicarEmbarqueDialog } from "../useDuplicarEmbarqueDialog";

const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
// SAFE-CAST: fixture mínimo de EmbarqueRow para probar idempotencia del diálogo.
const embarque = { id: "emb-1", tipo_contenedor: "40HC", peso_kg: 1000, volumen_m3: 20, piezas: 10 } as unknown as EmbarqueRow;

describe("useDuplicarEmbarqueDialog idempotencia", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reutiliza requestId en reintento, lo cambia si cambia el payload y lo resetea en éxito", async () => {
    mocks.mutateAsync
      .mockRejectedValueOnce(new Error("red"))
      .mockRejectedValueOnce(new Error("red"))
      .mockResolvedValueOnce([{ id: "emb-2", expediente: "EXP-2" }]);
    const onOpenChange = vi.fn();
    const { result } = renderHook(() => useDuplicarEmbarqueDialog({ embarque, open: true, onOpenChange }), { wrapper });
    act(() => result.current.updateCampo(0, "num_contenedor", "MSCU1234567"));

    await act(async () => { await result.current.handleConfirmar(); });
    const req1 = mocks.mutateAsync.mock.calls[0][0].requestId;
    expect(typeof req1).toBe("string");

    await act(async () => { await result.current.handleConfirmar(); });
    expect(mocks.mutateAsync.mock.calls[1][0].requestId).toBe(req1);

    act(() => result.current.updateCampo(0, "num_contenedor", "MSCU7654321"));
    await act(async () => { await result.current.handleConfirmar(); });
    const req2 = mocks.mutateAsync.mock.calls[2][0].requestId;
    expect(req2).not.toBe(req1);
    expect(mocks.ok).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mocks.navigate).toHaveBeenCalledWith("/embarques/emb-2");
  });
});
