import { beforeEach, expect, it, vi } from "vitest";
import { isExpectedBusinessError, reportQueryError } from "@/lib/query/queryErrorReporting";
import { bridge } from "../services/bridge";

const mock = vi.hoisted(() => ({ invoke: vi.fn(), report: vi.fn(), breadcrumb: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: mock.invoke } } }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => ({ organizationId: "empresa-de-prueba", assertCurrent: () => undefined }),
}));
vi.mock("@/lib/observability/reportCaughtError", () => ({ reportCaughtError: mock.report }));
vi.mock("@sentry/react", () => ({ addBreadcrumb: mock.breadcrumb }));

beforeEach(() => vi.clearAllMocks());

function respuesta(status: number, code: string) {
  const response = Response.json({ error: "Detalle de prueba del proveedor", code }, { status });
  mock.invoke.mockResolvedValueOnce({ data: null, error: { context: response } });
}

it.each([
  ["reconciliation", 409, "LC_BRIDGE_CLOSING_REVIEW_REQUIRED"],
  ["closing-detail", 409, "LC_BRIDGE_CLOSING_REVIEW_REQUIRED"],
  ["history-preview", 409, "LC_BRIDGE_HISTORY_REVIEW_REQUIRED"],
  ["history-preview", 422, "LC_BRIDGE_INVALID_PERIOD"],
] as const)("clasifica el rechazo esperado de %s (%s, %s) sin crear un error en Sentry", async (action, status, code) => {
  respuesta(status, code);
  await expect(bridge("empresa-de-prueba", action)).rejects.toSatisfy((error: unknown) => {
    reportQueryError(error, "query", "librepaq");
    return isExpectedBusinessError(error);
  });
  await vi.waitFor(() => expect(mock.breadcrumb).toHaveBeenCalledWith(expect.objectContaining({
    category: "react_query", message: "business_validation",
  })));
  expect(mock.report).not.toHaveBeenCalled();
});

it("conserva el 503 como error técnico sin adjuntar el contenido de la respuesta", async () => {
  respuesta(503, "LC_BRIDGE_CLOSING_REVIEW_REQUIRED");
  await expect(bridge("empresa-de-prueba", "reconciliation")).rejects.toSatisfy((error: unknown) => {
    reportQueryError(error, "query", "librepaq");
    return !isExpectedBusinessError(error);
  });
  expect(mock.report).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: "No se pudo consultar la integración.", status: 503, expected: false }),
    expect.objectContaining({ feature: "react_query", query_root: "librepaq" }), undefined,
  );
  expect(mock.report.mock.calls[0][0]).not.toHaveProperty("cause", expect.anything());
  expect(mock.breadcrumb).not.toHaveBeenCalled();
});

it("un 409 con un código desconocido sigue siendo un error reportable", async () => {
  respuesta(409, "LC_BRIDGE_UNKNOWN");
  await expect(bridge("empresa-de-prueba", "history-preview")).rejects.toSatisfy((error: unknown) => {
    reportQueryError(error, "query", "librepaq");
    return !isExpectedBusinessError(error);
  });
  expect(mock.report).toHaveBeenCalledOnce();
});
