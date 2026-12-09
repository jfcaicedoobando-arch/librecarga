import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";

const mocks = vi.hoisted(() => ({
  subir: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock("@/features/cxp/services", () => ({
  subirArchivosNcProveedor: mocks.subir,
}));
vi.mock("@/features/cxp/services/proveedorNotasCredito", () => ({
  aplicarNotaCredito: vi.fn(),
  aprobarNotaCredito: vi.fn(),
  cancelarNotaCredito: vi.fn(),
  crearNotaCreditoProveedor: vi.fn(),
  fetchNotasCreditoFactura: vi.fn(),
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: mocks.notifyError,
  notifySuccess: vi.fn(),
}));

import { useSubirArchivosNcProveedor } from "../useNotasCreditoProveedor";

describe("useSubirArchivosNcProveedor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("muestra aviso no bloqueante cuando falla la subida de adjuntos", async () => {
    const err = new Error("storage timeout");
    mocks.subir.mockRejectedValueOnce(err);
    const { result } = renderHook(() => useSubirArchivosNcProveedor("fac-1"), {
      wrapper: createWrapper(),
    });
    const xmlFile = new File(["<cfdi/>"], "nc.xml", { type: "application/xml" });

    await act(async () => {
      await expect(
        result.current.mutateAsync({
          ncId: "nc-1",
          organizationId: "org-1",
          xmlFile,
          pdfFile: null,
        }),
      ).rejects.toThrow("storage timeout");
    });

    await waitFor(() =>
      expect(mocks.notifyError).toHaveBeenCalledWith(undefined, {
        title: "NC registrada, pero no se pudieron subir los adjuntos.",
        error: err,
        method: "DIALOG_NC_PROV_UPLOAD",
      }),
    );
  });
});
