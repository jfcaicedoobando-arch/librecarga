/** @vitest-environment jsdom */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
  notifyInfo: vi.fn(),
}));
vi.mock("@/lib/observability/reportCaughtError", () => ({
  reportCaughtError: vi.fn(),
}));
vi.mock("@/features/facturacion/services/facturapi", () => ({
  duplicarFacturaParaSustitucion: vi.fn().mockResolvedValue("nueva-f2"),
}));
vi.mock("@/features/facturacion/services/sustitutasDeFactura", () => ({
  listarSustitutas: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/features/facturacion/services/sustitucionPersistence", () => ({
  writePersisted: vi.fn(),
}));

import { useDuplicarParaSustitucion } from "../useDuplicarParaSustitucion";
import { facturacion, facturas } from "../../queryKeys";

function wrapper(qc: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("useDuplicarParaSustitucion (FIN-M9)", () => {
  it("invalida facturas.all y facturacion.bandejaPrefix() al duplicar", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const onDuplicada = vi.fn();
    const scope = { facturaId: "f1", open: true };
    const { result } = renderHook(
      () =>
        useDuplicarParaSustitucion({
          facturaId: "f1",
          scope,
          capturar: () => () => true,
          onDuplicada,
        }),
      { wrapper: wrapper(qc) },
    );

    act(() => result.current.duplicar());
    await waitFor(() => expect(onDuplicada).toHaveBeenCalledWith("nueva-f2"));

    expect(spy).toHaveBeenCalledWith({ queryKey: facturas.all });
    expect(spy).toHaveBeenCalledWith({ queryKey: facturacion.bandejaPrefix() });
    qc.clear();
  });
});
