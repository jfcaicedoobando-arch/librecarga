import { describe, it, expect, beforeEach, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import {
  revalidarTarifa,
  solicitarReaprobacionVentas,
  resolverReaprobacion,
  crearEmbarqueBorradorConDecision,
} from "@/features/cotizacion/services/revalidacion";

beforeEach(() => {
  mock.rpcCalls.length = 0;
  mock.tableCalls.length = 0;
});

describe("revalidarTarifa", () => {
  it("detiene la revalidación mientras falta la paridad y falla cerrado sin respuesta", async () => {
    mock.setRpcResult("cotizacion_tc_embarque", { data: true, error: null });
    await expect(revalidarTarifa("cot-1", true)).rejects.toThrow("LC_COT_TC_REQUERIDO");
    expect(mock.rpcCalls).toHaveLength(1);
    mock.setRpcResult("cotizacion_tc_embarque", { data: null, error: null });
    await expect(revalidarTarifa("cot-1", true)).rejects.toThrow(/verificar el tipo de cambio/);
    mock.setRpcResult("cotizacion_tc_embarque", { data: null, error: { message: "Sin permisos" } });
    await expect(revalidarTarifa("cot-1", true)).rejects.toThrow("Sin permisos");
  });
  it("parsea el payload de la RPC a ResultadoRevalidacion tipado", async () => {
    mock.setRpcResult("revalidar_tarifa_cotizacion", {
      data: {
        tarifa_vigente: true,
        agente_sin_cupo: false,
        severidad: "informativa",
        cambios: [
          { concepto: "Flete", moneda: "USD", monto_anterior: 100, monto_actual: 103, delta_abs: 3, delta_pct: 3 },
        ],
        umbral_pct: 5,
        max_delta_pct: 3,
      },
      error: null,
    });
    const out = await revalidarTarifa("cot-1");
    expect(out.severidad).toBe("informativa");
    expect(out.cambios).toHaveLength(1);
    expect(out.cambios[0].moneda).toBe("USD");
    expect(out.max_delta_pct).toBe(3);
  });

  it("bloquea un payload vacío para no convertirlo en sin_cambios", async () => {
    mock.setRpcResult("revalidar_tarifa_cotizacion", { data: null, error: null });
    await expect(revalidarTarifa("cot-2")).rejects.toThrow("No se pudo interpretar");
  });

  it("bloquea una severidad desconocida para exigir revisión explícita", async () => {
    mock.setRpcResult("revalidar_tarifa_cotizacion", {
      data: { severidad: "pendiente", cambios: [] }, error: null,
    });
    await expect(revalidarTarifa("cot-2")).rejects.toThrow("estado desconocido");
  });

  it("bloquea una lista de cambios ausente para no ocultar diferencias", async () => {
    mock.setRpcResult("revalidar_tarifa_cotizacion", {
      data: { severidad: "informativa" }, error: null,
    });
    await expect(revalidarTarifa("cot-2")).rejects.toThrow("cambios incompletos");
  });

  it("propaga error de la RPC revalidar_tarifa_cotizacion", async () => {
    mock.setRpcResult("revalidar_tarifa_cotizacion", { data: null, error: { message: "boom" } });
    await expect(revalidarTarifa("cot-3")).rejects.toThrow("boom");
  });
});

describe("solicitarReaprobacionVentas", () => {
  it("invoca la RPC con el delta", async () => {
    mock.setRpcResult("solicitar_reaprobacion_tarifa", { data: null, error: null });
    await solicitarReaprobacionVentas("cot-1", { foo: 1 });
    const call = mock.rpcCalls.find((c) => c.fn === "solicitar_reaprobacion_tarifa");
    expect(call).toBeTruthy();
    expect((call!.args as { p_delta_jsonb: unknown }).p_delta_jsonb).toEqual({ foo: 1 });
  });
  it("propaga error de solicitarReaprobacionVentas", async () => {
    mock.setRpcResult("solicitar_reaprobacion_tarifa", { data: null, error: { message: "x" } });
    await expect(solicitarReaprobacionVentas("c", {})).rejects.toThrow("x");
  });
});

describe("resolverReaprobacion", () => {
  it("envía decision reaprobada/rechazada", async () => {
    mock.setRpcResult("resolver_reaprobacion_tarifa", { data: null, error: null });
    await resolverReaprobacion("cot-9", "reaprobada");
    const call = mock.rpcCalls.find((c) => c.fn === "resolver_reaprobacion_tarifa");
    expect((call!.args as { p_decision: string }).p_decision).toBe("reaprobada");
  });
});

describe("crearEmbarqueBorradorConDecision", () => {
  it("conserva el código SQL para diagnosticar cambios entre validación y creación", async () => {
    const error = { code: "P0001", message: "LC_TARIFA_APLICADA_INVALIDA" };
    mock.setRpcResult("crear_embarque_borrador_desde_cotizacion", { data: null, error });
    await expect(crearEmbarqueBorradorConDecision("cot-1", "refrescada", "tar-1", {}))
      .rejects.toMatchObject(error);
  });

  it.each([
    ["P0001", "LC_COT_TC_REQUERIDO: monedas mixtas", true],
    ["P0001", "LC_COT_TC_REQUERIDO_DESCONOCIDO", false],
    ["P0001", "LC_COT_VENTA_NO_REFLEJADA", false],
    ["42501", "LC_COT_TC_REQUERIDO", false],
  ] as const)("clasifica solo reglas conocidas %s %s", async (code, message, expected) => {
    const error = { code, message };
    mock.setRpcResult("crear_embarque_borrador_desde_cotizacion", { data: null, error });
    const fallo = await crearEmbarqueBorradorConDecision("cot-1", "sin_cambios", null, {}).catch(e => e);
    expect(fallo).toMatchObject(error);
    expect(fallo.expected === true).toBe(expected);
  });

  it("devuelve el id del embarque y manda los 4 parámetros", async () => {
    mock.setRpcResult("crear_embarque_borrador_desde_cotizacion", {
      data: "emb-42",
      error: null,
    });
    const id = await crearEmbarqueBorradorConDecision("cot-1", "refrescada", "tar-2", { d: 1 });
    expect(id).toBe("emb-42");
    const args = mock.rpcCalls.find((c) => c.fn === "crear_embarque_borrador_desde_cotizacion")
      ?.args as Record<string, unknown>;
    expect(args.p_decision).toBe("refrescada");
    expect(args.p_tarifa_id_aplicada).toBe("tar-2");
    expect(args.p_delta_jsonb).toEqual({ d: 1 });
  });

  it("sin tarifa aplicada usa el valor NULL predeterminado del RPC", async () => {
    mock.setRpcResult("crear_embarque_borrador_desde_cotizacion", { data: "emb-43", error: null });
    await expect(crearEmbarqueBorradorConDecision("cot-1", "sin_cambios", null, null)).resolves.toBe("emb-43");
    const args = JSON.parse(JSON.stringify(mock.rpcCalls.at(-1)?.args));
    expect(args).toEqual({ p_cotizacion_id: "cot-1", p_decision: "sin_cambios", p_delta_jsonb: null });
  });

  it("falla si crearEmbarqueBorradorConDecision no devuelve id", async () => {
    mock.setRpcResult("crear_embarque_borrador_desde_cotizacion", { data: null, error: null });
    await expect(
      crearEmbarqueBorradorConDecision("cot-1", "sin_cambios", null, null),
    ).rejects.toThrow();
  });
});
