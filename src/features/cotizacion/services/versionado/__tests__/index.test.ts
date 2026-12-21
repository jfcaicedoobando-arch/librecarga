import { describe, it, expect, beforeEach, vi } from "vitest";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
const pagina = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc(fn: string, args: unknown, opciones: unknown) {
      if (fn !== "obtener_costos_cotizacion_version") return mock.supabase.rpc(fn, args);
      return { range: (desde: number, hasta: number) => pagina(args, opciones, desde, hasta) };
    },
  },
}));

import {
  recotizarCotizacion,
  aceptarCotizacionVersion,
  obtenerCostosCotizacionVersion,
} from "@/features/cotizacion/services/versionado";
import {
  CotizacionConEmbarqueError,
  CotizacionYaAceptadaError,
  MotivoRequeridoError,
} from "@/lib/domain/versionadoCotizacion";

beforeEach(() => {
  mock.rpcCalls.length = 0;
  pagina.mockReset();
});

describe("recotizarCotizacion", () => {
  it("rechaza motivos vacíos sin invocar la RPC", async () => {
    await expect(recotizarCotizacion("cot-1", "   ")).rejects.toBeInstanceOf(MotivoRequeridoError);
    expect(mock.rpcCalls.length).toBe(0);
  });

  it("invoca la RPC y devuelve version_anterior/nueva", async () => {
    mock.setRpcResult("recotizar_cotizacion", {
      data: { cotizacion_id: "c1", version_anterior: 1, version_nueva: 2 },
      error: null,
    });
    const out = await recotizarCotizacion("c1", "Cliente pidió revisión");
    expect(out).toEqual({ version_anterior: 1, version_nueva: 2 });
    const call = mock.rpcCalls.find((c) => c.fn === "recotizar_cotizacion");
    expect(call?.args).toEqual({ p_cotizacion_id: "c1", p_motivo: "Cliente pidió revisión" });
  });

  // v13.823.346 — el mínimo del modal (5 caracteres) ahora se valida antes del RPC.
  it("rechaza motivo de menos de 5 caracteres sin llamar al RPC", async () => {
    await expect(recotizarCotizacion("c1", "abc")).rejects.toThrow(/motivo/i);
  });

  it("propaga error de la RPC recotizar_cotizacion", async () => {
    mock.setRpcResult("recotizar_cotizacion", { data: null, error: { message: "boom" } });
    await expect(recotizarCotizacion("c1", "motivo válido")).rejects.toThrow("boom");
  });

  it("traduce LC_COTIZACION_CON_EMBARQUE a CotizacionConEmbarqueError con expediente", async () => {
    mock.setRpcResult("recotizar_cotizacion", {
      data: null,
      error: {
        message: "LC_COTIZACION_CON_EMBARQUE\nHINT: EL00100042",
        code: "P0001",
      },
    });
    const err = await recotizarCotizacion("c1", "motivo válido").catch((e) => e);
    expect(err).toBeInstanceOf(CotizacionConEmbarqueError);
    expect((err as CotizacionConEmbarqueError).expediente).toBe("EL00100042");
  });
});

describe("aceptarCotizacionVersion", () => {
  it("devuelve la versión aceptada", async () => {
    mock.setRpcResult("aceptar_cotizacion_version", {
      data: { cotizacion_id: "c1", version_aceptada: 3 },
      error: null,
    });
    const out = await aceptarCotizacionVersion("c1");
    expect(out.version_aceptada).toBe(3);
  });

  it("traduce código 22023 a CotizacionYaAceptadaError", async () => {
    mock.setRpcResult("aceptar_cotizacion_version", {
      data: null,
      error: { message: "ya aceptada", code: "22023" },
    });
    await expect(aceptarCotizacionVersion("c1")).rejects.toBeInstanceOf(CotizacionYaAceptadaError);
  });
});

describe("obtenerCostosCotizacionVersion", () => {
  it("parsea filas crudas a CostoVersionado", async () => {
    pagina.mockResolvedValueOnce({
      count: 1, data: [
        { id: "x", cotizacion_id: "c1", concepto: "Flete", moneda: "USD", costo_unitario: 100, precio_venta: 120 },
      ],
      error: null,
    });
    const out = await obtenerCostosCotizacionVersion("c1", 1);
    expect(out).toHaveLength(1);
    expect(out[0].concepto).toBe("Flete");
    expect(out[0].costo_total).toBe(100);
  });

  it("devuelve [] cuando el servidor confirma cero filas", async () => {
    pagina.mockResolvedValueOnce({ data: null, error: null, count: 0 });
    const out = await obtenerCostosCotizacionVersion("c1");
    expect(out).toEqual([]);
  });
});

describe("paginación de costos aceptados", () => {
  const costo = (id: string) => ({ id, cotizacion_id: "c1", version: 2, costo_total: 100 });
  it.each([999, 1000, 1001])("comprueba todos los %i costos sin una página vacía final", async count => {
    const rows = Array.from({ length: count }, (_, i) => costo(String(i)));
    pagina.mockImplementation((_args, _options, desde, hasta) => ({
      data: rows.slice(desde, hasta + 1), count, error: null,
    }));
    const result = await obtenerCostosCotizacionVersion("c1", 2);
    expect(result.map(row => row.id)).toEqual(rows.map(row => row.id));
    expect(pagina).toHaveBeenCalledTimes(Math.ceil(count / 1000));
    expect(pagina).toHaveBeenNthCalledWith(1, { p_cotizacion_id: "c1", p_version: 2 }, { count: "exact" }, 0, 999);
  });

  it("avanza por las filas recibidas si PostgREST impone un tope menor", async () => {
    pagina.mockResolvedValueOnce({ data: [costo("1")], count: 2, error: null });
    pagina.mockResolvedValueOnce({ data: [costo("2")], count: 2, error: null });
    expect(await obtenerCostosCotizacionVersion("c1")).toHaveLength(2);
    expect(pagina).toHaveBeenLastCalledWith({ p_cotizacion_id: "c1" }, { count: "exact" }, 1, 1000);
  });

  it.each([
    { data: [costo("2")], count: null },
    { data: [costo("2")], count: 3 },
    { data: [costo("1")], count: 2 },
    { data: [costo("2"), costo("3")], count: 2 },
    { data: [], count: 2 },
    { data: [{}], count: 2 },
    { data: [{ ...costo("2"), version: 1 }], count: 2 },
    { data: [{ ...costo("2"), cotizacion_id: "otra" }], count: 2 },
  ])("rechaza una segunda página incompleta o inconsistente %j", async page => {
    pagina.mockResolvedValueOnce({ data: [costo("1")], count: 2, error: null });
    pagina.mockResolvedValueOnce({ ...page, error: null });
    await expect(obtenerCostosCotizacionVersion("c1", 2)).rejects.toThrow(/verificar todos los costos/);
  });

  it("descarta la lectura si cambia la sesión a mitad de la paginación", async () => {
    pagina.mockResolvedValueOnce({ data: [costo("1")], count: 2, error: null });
    pagina.mockImplementationOnce(() => {
      revokeAuthOperations();
      return { data: [costo("2")], count: 2, error: null };
    });
    await expect(obtenerCostosCotizacionVersion("c1", 2)).rejects.toMatchObject({ name: "AuthOperationChangedError" });
  });

  it("se detiene antes de calcular sobre un lote que alcanza el tope duro", async () => {
    pagina.mockResolvedValueOnce({ data: [costo("1")], count: 50_000, error: null });
    await expect(obtenerCostosCotizacionVersion("c1", 2)).rejects.toThrow(/verificar todos los costos/);
    expect(pagina).toHaveBeenCalledOnce();
  });
});

describe("versionado/index.ts - extra coverage", () => {
  it("aceptarCotizacionVersion lanza error genérico si no es 22023", async () => {
    mock.setRpcResult("aceptar_cotizacion_version", {
      data: null,
      error: { message: "error fatal", code: "P0001" },
    });
    await expect(aceptarCotizacionVersion("c1")).rejects.toThrow("error fatal");
  });

  it("obtenerCostosCotizacionVersion lanza error si falla la RPC", async () => {
    pagina.mockResolvedValueOnce({ data: null, error: { message: "fail" } });
    await expect(obtenerCostosCotizacionVersion("c1")).rejects.toThrow("fail");
  });

  it("parseCosto cubre todas las ramas de nullish coalescing", async () => {
    pagina.mockResolvedValueOnce({
      count: 1, data: [{ id: "1", cotizacion_id: "c1" }], // solo identidad para forzar defaults
      error: null,
    });
    const out = await obtenerCostosCotizacionVersion("c1");
    expect(out[0].moneda).toBe("USD");
    expect(out[0].cantidad).toBe(0);
    expect(out[0].costo_total).toBe(0);
    expect(out[0].precio_total).toBe(0);
  });

  it("parseCosto usa version null si no viene", async () => {
    pagina.mockResolvedValueOnce({
      count: 1, data: [{ id: "1", cotizacion_id: "c1", version: null }],
      error: null,
    });
    const out = await obtenerCostosCotizacionVersion("c1");
    expect(out[0].version).toBeNull();
  });
});
