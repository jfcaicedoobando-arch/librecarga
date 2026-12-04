import { describe, it, expect, vi, beforeEach } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: invokeMock } },
}));

const parseFunctionErrorMock = vi.hoisted(() => vi.fn());
vi.mock("@/features/facturacion/services/facturapiError", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/facturacion/services/facturapiError")>();
  return {
    ...actual,
    parseFunctionError: (...args: unknown[]) => parseFunctionErrorMock(...args),
  };
});

import { consultarEstadoFacturapi } from "@/features/facturacion/services/facturapiConsultar";
import { FacturapiError } from "@/features/facturacion/services/facturapiError";

describe("consultarEstadoFacturapi", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    parseFunctionErrorMock.mockReset();
  });

  it("consultarEstadoFacturapi invoca facturapi-consultar y devuelve el resultado reconciliado", async () => {
    const payload = {
      ok: true as const,
      reconciliada: true,
      divergencias: [],
      remoto: {
        status: "valid",
        cancellation_status: "none",
        canceled_at: null,
        uuid: "UUID-1",
        folio: 42,
        serie: "A",
        related_documents: [],
      },
      local: { estado: "timbrada", cancellation_status: "none", uuid_fiscal: "UUID-1" },
    };
    invokeMock.mockResolvedValue({ data: payload, error: null });

    const res = await consultarEstadoFacturapi("fac-123");

    expect(invokeMock).toHaveBeenCalledWith("facturapi-consultar", {
      body: { factura_id: "fac-123" },
    });
    expect(res).toEqual(payload);
  });

  it("consultarEstadoFacturapi lanza FacturapiError con transient=true cuando el edge error lo indica", async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error("502 Bad Gateway") });
    parseFunctionErrorMock.mockResolvedValue({ message: "Timeout SAT", transient: true });

    await expect(consultarEstadoFacturapi("fac-err-1")).rejects.toMatchObject({
      name: "FacturapiError",
      message: "Timeout SAT",
      transient: true,
    });
  });

  it("consultarEstadoFacturapi usa body.error o fallback cuando parseFunctionError no devuelve message", async () => {
    invokeMock.mockResolvedValue({ data: null, error: { message: "fallo transporte" } });
    parseFunctionErrorMock.mockResolvedValue({ error: "Credenciales inválidas" });

    await expect(consultarEstadoFacturapi("fac-err-2")).rejects.toThrow("Credenciales inválidas");

    invokeMock.mockResolvedValue({ data: null, error: {} });
    parseFunctionErrorMock.mockResolvedValue({});

    await expect(consultarEstadoFacturapi("fac-err-3")).rejects.toThrow(
      "No se pudo consultar el estado en FacturApi.",
    );
  });

  it("consultarEstadoFacturapi lanza FacturapiError no transitorio si data viene vacío o con error de negocio", async () => {
    invokeMock.mockResolvedValue({ data: null, error: null });
    await expect(consultarEstadoFacturapi("fac-empty")).rejects.toBeInstanceOf(FacturapiError);
    await expect(consultarEstadoFacturapi("fac-empty")).rejects.toThrow("Respuesta vacía de FacturApi.");

    invokeMock.mockResolvedValue({ data: { error: "Factura sin id remoto" }, error: null });
    await expect(consultarEstadoFacturapi("fac-biz")).rejects.toMatchObject({
      message: "Factura sin id remoto",
      transient: false,
    });
  });
});
