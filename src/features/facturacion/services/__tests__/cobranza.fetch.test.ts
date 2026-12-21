/**
 * Ola v16 (4): el término de búsqueda de cobranza viaja escapado a
 * `cobranza_listado`, que arma el patrón `%term%`. Sin escapar, `%` y `_`
 * tecleados por el usuario actuaban como comodines.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { fetchCobranza } from "@/features/facturacion/services/cobranza";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [], error: null });
});

function paramsUltimaLlamada(): Record<string, unknown> {
  return rpc.mock.calls.at(-1)?.[1] as Record<string, unknown>;
}

describe("fetchCobranza · escape del buscador", () => {
  it("trata `%` como literal", async () => {
    await fetchCobranza({ search: "100%" });
    expect(paramsUltimaLlamada().p_search).toBe("100\\%");
  });

  it("trata `_` como literal", async () => {
    await fetchCobranza({ search: "F_2026" });
    expect(paramsUltimaLlamada().p_search).toBe("F\\_2026");
  });

  it("no altera un término normal", async () => {
    await fetchCobranza({ search: "ACME" });
    expect(paramsUltimaLlamada().p_search).toBe("ACME");
  });

  it("omite el filtro cuando el término está vacío", async () => {
    await fetchCobranza({ search: "" });
    expect(paramsUltimaLlamada().p_search).toBeUndefined();
  });

  it("FIN-H1: detecta el límite y falla visible si no puede demostrar el total", async () => {
    await fetchCobranza({});
    expect(paramsUltimaLlamada().p_limit).toBe(1000);
    prepararPaginas(1000, () => ({ count: null }));
    await expect(fetchCobranza({})).rejects.toThrow(/LC_RESULTADO_TRUNCADO/);
  });
});

function prepararPaginas(n: number, cambios = (_inicio: number) => ({})) {
  const filas = Array.from({ length: n }, (_, i) => ({ id: "f-" + i, saldo: 116 }));
  const range = vi.fn((inicio: number, fin: number) => ({
    data: filas.slice(inicio, fin + 1), error: null, count: n, ...cambios(inicio),
  }));
  const order = vi.fn().mockReturnThis();
  rpc.mockResolvedValueOnce({ data: filas.slice(0, 1000), error: null })
    .mockImplementation(() => ({ range, order }));
  return { range, order };
}

describe("cartera completa", () => {
  it.each([999, 1000, 1001, 4999])("conserva todas las facturas y el filtro con %i filas", async (n) => {
    const { range, order } = prepararPaginas(n);
    const rows = await fetchCobranza({ moneda: "MXN", cliente_id: "cliente", estatus: "Vigente" });
    expect(rows).toHaveLength(n);
    expect(rows.at(-1)?.id).toBe("f-" + (n - 1));
    expect(rows.reduce((s, f) => s + f.saldo, 0)).toBe(n * 116);
    expect(range).toHaveBeenCalledTimes(n < 1000 ? 0 : Math.ceil(n / 1000));
    if (n >= 1000) {
      expect(order.mock.calls.slice(0, 2)).toEqual([["fecha_vencimiento", { nullsFirst: false }], ["id"]]);
      expect(paramsUltimaLlamada()).toMatchObject({ p_limit: 5000, p_moneda: "MXN", p_cliente_id: "cliente", p_estatus: "Vigente" });
    }
  });
  it("bloquea el techo interno de la RPC", async () => {
    prepararPaginas(5000);
    await expect(fetchCobranza()).rejects.toThrow(/LC_RESULTADO_TRUNCADO/);
  });
  it.each([{ data: [] }, { count: 1002 }, { data: [{ id: "f-0" }] }])("rechaza páginas inconsistentes %j", async (cambio) => {
    prepararPaginas(1001, start => start ? cambio : {});
    await expect(fetchCobranza()).rejects.toThrow(/cartera cambió/);
  });
  it("descarta las filas de la sesión anterior", async () => {
    prepararPaginas(1001, start => {
      if (start) revokeAuthOperations();
      return {};
    });
    await expect(fetchCobranza()).rejects.toThrow(/organización activa/);
  });
  it("propaga el error tardío sin devolver cifras parciales", async () => {
    prepararPaginas(1001, start => start ? { error: new Error("red") } : {});
    await expect(fetchCobranza()).rejects.toThrow("red");
  });
});
