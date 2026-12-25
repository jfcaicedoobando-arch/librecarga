/**
 * v13.823.16 (Sentry JAVASCRIPT-REACT-5N / -5P) · un error de PostgREST sin
 * mensaje ya no debe titularse "unknown error": se clasifica como fallo de red
 * (u offline) e incluye la consulta afectada para que el issue sea accionable.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const sentryMock = vi.hoisted(() => ({
  captureException: vi.fn(),
  addBreadcrumb: vi.fn(),
  isEnabled: () => true,
}));

vi.mock("@sentry/react", () => sentryMock);
vi.mock("@/lib/observability/sentry/core", () => ({ initSentry: vi.fn(), isSentryReady: () => true }));

import { reportQueryError } from "../queryErrorReporting";

async function flush(): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if (sentryMock.captureException.mock.calls.length > 0) return;
    await new Promise((r) => setTimeout(r, 5));
  }
}

const setOnline = (valor: boolean): void => {
  Object.defineProperty(navigator, "onLine", { value: valor, configurable: true });
};

beforeEach(() => {
  sentryMock.captureException.mockClear();
  setOnline(true);
});
afterEach(() => vi.clearAllMocks());

describe("reportQueryError — errores sin mensaje", () => {
  it("clasifica como fallo de red e incluye la consulta afectada", async () => {
    reportQueryError({ message: "" }, "query", "embarques");
    await flush();

    const [error, opciones] = sentryMock.captureException.mock.calls[0];
    expect((error as Error).message).toContain("Fallo de red");
    expect((error as Error).message).toContain("embarques");
    expect((error as Error).message).not.toContain("unknown error");
    expect(opciones.tags.error_kind).toBe("network");
    expect(opciones.tags.query_root).toBe("embarques");
  });

  it("marca error_kind=offline cuando el navegador está sin conexión", async () => {
    setOnline(false);
    reportQueryError({ message: "", status: 0 }, "query", "facturas");
    await flush();

    const [error, opciones] = sentryMock.captureException.mock.calls[0];
    expect((error as Error).message).toContain("Sin conexión");
    expect(opciones.tags.error_kind).toBe("offline");
    expect(opciones.tags.http_status).toBe("0");
  });

  it("conserva el SQLSTATE y la operación de una denegación inesperada", async () => {
    // A routine permission denial is silent; this fixture is an explicit regression.
    reportQueryError({ message: "permission denied for table facturas", code: "42501", expected: false }, "query", "facturas");
    await flush();

    const [error, opciones] = sentryMock.captureException.mock.calls[0];
    expect((error as Error).message).toBe("Error de base de datos (42501)");
    expect(opciones.tags.query_root).toBe("facturas");
    expect(opciones.tags.pg_code).toBe("42501");
    expect(opciones.tags.error_kind).toBe("db_error");
  });
});

describe("reportQueryError — validaciones de vinculación de Compras", () => {
  it.each([
    "LC_CXP_VINCULO_PROVEEDOR",
    "LC_CXP_VINCULO_MONEDA",
    "LC_CXP_VINCULO_TC_REQUERIDO",
    "LC_CXP_VINCULO_SOBREASIGNADO",
  ])("conserva sólo el código aprobado %s", async (rule) => {
    const privateText = "Folio FICTICIO-990, expediente ERP-123, importe 4321.99";
    const raw = { code: "P0001", message: rule + ": " + privateText, details: privateText, hint: privateText };
    reportQueryError(raw, "mutation", undefined, { payload: raw });
    await flush();

    const [error, context] = sentryMock.captureException.mock.calls[0];
    expect(error.message).toBe("Error de base de datos (P0001)");
    expect(error.cause).toBeUndefined();
    expect(context.tags).toMatchObject({ pg_code: "P0001", pg_rule: rule });
    expect(context.extra).toEqual({});
    expect(JSON.stringify([error, context])).not.toContain(privateText);
  });

  it.each([
    { code: "P0001", message: "LC_CXP_VINCULO_NO_REVISADO: valor interno" },
    { code: "P0001", message: "falló LC_CXP_VINCULO_MONEDA", details: "LC_CXP_VINCULO_MONEDA" },
    { code: "22007", message: "LC_CXP_VINCULO_MONEDA: otro SQLSTATE" },
  ])("reporta errores sin derivar etiquetas de cadenas no autorizadas", async (raw) => {
    reportQueryError(raw, "mutation", undefined);
    await flush();

    const [error, context] = sentryMock.captureException.mock.calls[0];
    expect(error.message).toBe("Error de base de datos (" + raw.code + ")");
    expect(context.tags.pg_rule).toBeUndefined();
  });
});

describe("AE · diagnósticos de traspasos sin datos bancarios", () => {
  it.each([
    "LC_TRASPASO_FECHA_REQUERIDA", "LC_TRASPASO_FECHA_FUTURA",
    "LC_TRASPASO_FECHA_ANTERIOR_CORTE", "LC_TRASPASO_SALDO_INSUFICIENTE",
  ])("identifica %s sin copiar el detalle SQL", async (rule) => {
    const privado = "cuenta PRUEBA-99 saldo 4488.55";
    const raw = { code: "22023", message: rule + ": " + privado, details: privado, hint: privado };
    reportQueryError(raw, "mutation", "tesoreria", { payload: raw }, "traspaso");
    await flush();
    expect(sentryMock.captureException).toHaveBeenCalledOnce();
    const [error, context] = sentryMock.captureException.mock.calls[0];
    expect(context.tags).toMatchObject({ pg_code: "22023", pg_rule: rule });
    expect(context.extra).toEqual({});
    expect(error.message).toBe("Error de base de datos (22023)");
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify([error, context])).not.toContain(privado);
    expect(error.stack).not.toContain("4488.55");
  });

  it.each([
    ["22023", "LC_TRASPASO_SALDO_INSUFICIENTE_OTRO: dato"],
    ["22023", "rechazo LC_TRASPASO_FECHA_FUTURA: dato"],
    ["22023", "LC_CXP_VINCULO_MONEDA: dato"],
    ["P0001", "LC_TRASPASO_FECHA_FUTURA: dato"],
  ])("conserva el error %s sin inventar una regla", async (code, message) => {
    reportQueryError({ code, message }, "mutation", "tesoreria");
    await flush();
    const [error, context] = sentryMock.captureException.mock.calls[0];
    expect(context.tags.pg_rule).toBeUndefined();
    expect(error.message).toBe("Error de base de datos (" + code + ")");
  });
});

describe("proforma: conserva el candado pero no datos privados", () => {
  it.each([
    "LC_PROFORMA_EMBARQUE_INVALIDO", "LC_CONCEPTOS_AJENOS", "LC_CONCEPTOS_YA_ASIGNADOS",
    "LC_PROFORMA_IVA_OVERRIDE", "LC_PROFORMA_TC_REQUERIDO", "LC_DEMORA_NO_AUTORIZADA",
  ])("conserva sólo el código revisado %s", async (rule) => {
    const message = `${rule}: Expediente FICTICIO-990 importe 4321.99 private@example.test`;
    reportQueryError({ code: "P0001", message }, "mutation", "proformas");
    await flush();
    const [error, context] = sentryMock.captureException.mock.calls[0];
    expect(context.tags.pg_rule).toBe(rule);
    expect(error.message).toBe("Error de base de datos (P0001)");
    expect(error.cause).toBeUndefined();
    expect(JSON.stringify([error, context])).not.toContain("FICTICIO-990");
    expect(JSON.stringify([error, context])).not.toContain("4321.99");
    expect(JSON.stringify([error, context])).not.toContain("private@example.test");
  });
});

it("registra la validación como contexto sin exponer la consulta ni crear una incidencia", async () => {
  const validation = Object.assign(new Error("dato privado"), { expected: true });
  reportQueryError(validation, "query", "cotizacion", { queryKey: ["cotizacion", "dato privado"] });
  await vi.waitFor(() => expect(sentryMock.addBreadcrumb).toHaveBeenCalledTimes(1));
  expect(sentryMock.addBreadcrumb).toHaveBeenCalledWith({
    category: "react_query", level: "info", message: "business_validation",
    data: { kind: "query", category: "business_validation" },
  });
  expect(sentryMock.captureException).not.toHaveBeenCalled();
});
