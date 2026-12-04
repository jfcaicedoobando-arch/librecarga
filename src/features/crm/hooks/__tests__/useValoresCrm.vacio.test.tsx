import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const { fetchValores } = vi.hoisted(() => ({ fetchValores: vi.fn().mockResolvedValue([]) }));
vi.mock("@/features/crm/services/valoresCrm", async (orig) => ({
  ...(await orig<typeof import("@/features/crm/services/valoresCrm")>()), fetchValores,
}));
import { useValoresCrm } from "../usePropiedadesCrm";

const wrap = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe("useValoresCrm", () => {
  it("no consulta la base sin registro (evita 22P02 por id vacío)", () => {
    const { result } = renderHook(() => useValoresCrm(""), { wrapper: wrap });
    expect(result.current.fetchStatus).toBe("idle");
    expect(fetchValores).not.toHaveBeenCalled();
  });
});
