import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/observability/reportCaughtError", () => ({ reportCaughtError: vi.fn() }));

vi.mock("@sentry/react", () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  startSpan: vi.fn((_opts: unknown, fn: () => unknown) => fn()),
}));

const supabaseMock = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn().mockResolvedValue({
      data: { session: { access_token: "tok-abc" } },
    }),
  },
  functions: {
    invoke: vi.fn(),
  },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseMock }));

import { parseCfdiXml, CfdiUploadError } from "@/features/cxp/services/parseCfdi";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import {
  FunctionsHttpError,
  FunctionsFetchError,
} from "@supabase/supabase-js";

const xmlFile = () =>
  new File(["<cfdi/>"], "factura.xml", { type: "application/xml" });
const organizationId = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.mocked(reportCaughtError).mockClear();
  supabaseMock.auth.getSession.mockResolvedValue({
    data: { session: { access_token: "tok-abc" } },
  });
  supabaseMock.functions.invoke.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseCfdiXml", () => {
  it("invoca la edge function 'parse-cfdi-xml' con FormData y devuelve el JSON parseado", async () => {
    const payload = { cfdi: { uuid: "abc" }, ai: { categoria_id: null, notas: "" } };
    supabaseMock.functions.invoke.mockResolvedValue({ data: payload, error: null });

    const result = await parseCfdiXml(xmlFile(), [{ id: "c1", nombre: "Fletes" }], organizationId);

    expect(result).toEqual(payload);
    expect(supabaseMock.functions.invoke).toHaveBeenCalledWith(
      "parse-cfdi-xml",
      expect.objectContaining({ body: expect.any(FormData) }),
    );
    const opciones = supabaseMock.functions.invoke.mock.calls[0][1];
    expect(opciones.headers["x-organization-id"]).toBe(organizationId);
    expect((opciones.body as FormData).get("organization_id")).toBeNull();
  });

  it("muestra como aviso la ausencia de Comprobante sin reintentar ni reportar a Sentry", async () => {
    const response = Response.json({ error: "Falta elemento Comprobante" }, { status: 400 });
    supabaseMock.functions.invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(response) });

    await expect(parseCfdiXml(xmlFile(), [], organizationId)).rejects.toMatchObject({
      name: "ReglaNegocioError",
      message: "El XML no contiene el elemento Comprobante. Verifica que sea el XML original del CFDI.",
      expected: true,
    });
    expect(supabaseMock.functions.invoke).toHaveBeenCalledTimes(1);
    expect(reportCaughtError).not.toHaveBeenCalled();
  });

  it("conserva el reporte de otros HTTP 400", async () => {
    const fakeResponse = new Response(JSON.stringify({ error: "XML malformado" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
    const httpError = new FunctionsHttpError(fakeResponse);
    supabaseMock.functions.invoke.mockResolvedValue({ data: null, error: httpError });

    await expect(parseCfdiXml(xmlFile(), [], organizationId)).rejects.toMatchObject({
      name: "CfdiUploadError",
      context: { phase: "response", lastStatus: 400 },
    });
    expect(reportCaughtError).toHaveBeenCalledTimes(1);
  });

  it("reintenta y reporta un HTTP 503 aunque tenga el mismo mensaje", async () => {
    vi.useFakeTimers();
    try {
      const response = Response.json({ error: "Falta elemento Comprobante" }, { status: 503 });
      supabaseMock.functions.invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(response) });

      const result = parseCfdiXml(xmlFile(), [], organizationId).catch((error: unknown) => error);
      await vi.runAllTimersAsync();

      expect(await result).toMatchObject({ name: "CfdiUploadError", context: { lastStatus: 503, attemptCount: 3 } });
      expect(reportCaughtError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reintenta y envuelve FunctionsFetchError como fase 'request'", async () => {
    // v13.137.24: usamos fake timers para evitar los 4s reales de `sleep(BACKOFF)`
    // entre intentos. Con testTimeout=15s y singleFork bajo carga, los 4s reales
    // dejaban cero margen y producían flakes en CI.
    vi.useFakeTimers();
    try {
      const fetchError = new FunctionsFetchError(new TypeError("Failed to fetch"));
      supabaseMock.functions.invoke.mockResolvedValue({ data: null, error: fetchError });

      const promise = parseCfdiXml(xmlFile(), [], organizationId).catch((e) => e);
      await vi.runAllTimersAsync();
      const caught = await promise;

      expect(caught).toBeInstanceOf(CfdiUploadError);
      expect((caught as CfdiUploadError).context.phase).toBe("request");
      expect((caught as CfdiUploadError).context.attemptCount).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falla si no hay sesión activa", async () => {
    supabaseMock.auth.getSession.mockResolvedValueOnce({ data: { session: null } });
    await expect(parseCfdiXml(xmlFile(), [], organizationId)).rejects.toThrow();
    expect(supabaseMock.functions.invoke).not.toHaveBeenCalled();
  });
});
