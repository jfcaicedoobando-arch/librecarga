import { expect, it, vi } from "vitest";
import { fetchPagosRepPendientes, fetchRepsHistorico } from "../bandejasQueries";

const fetchMock = vi.hoisted(() => vi.fn<typeof globalThis.fetch>());
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("https://audit.invalid", "synthetic-placeholder", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchMock },
    }),
  };
});

const params = {
  search: "ACME, S.A.",
  filters: { estado: "Error" },
  dateFrom: "2026-01-01",
  dateTo: "",
  sortKey: "factura",
  sortDir: "asc" as const,
  range: { from: 500, to: 519 },
  page: 25,
  pageSize: 20,
};

it.each([["P187", "P-187"], ["P-187", "P187"]])("mantiene la búsqueda por cliente y reconoce %s con o sin guion", async (term, alternate) => {
  fetchMock.mockResolvedValueOnce(new Response("[]", { headers: { "content-range": "*/0" } }));
  await fetchRepsHistorico("org-a", { ...params, search: term });
  const url = new URL(String(fetchMock.mock.calls.at(-1)![0]));
  expect(url.searchParams.get("or")).toBe(`(busqueda.ilike.%${term}%,folio_rep.ilike.%${alternate}%)`);
  expect(url.searchParams.get("organization_id")).toBe("eq.org-a");
});

it("aplica búsqueda, estado, orden y rango al servidor y devuelve el total filtrado", async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
    id: "rep-501", factura_id: "factura", fecha_pago: "2026-10-10", monto: 100, moneda: "MXN",
    estado_rep: "Error", facturapi_rep_id: "PENDING:rep-501",
    facturas: { numero: "F-501", cliente_nombre: "ACME, S.A." },
  }]), { headers: { "content-type": "application/json", "content-range": "500-500/624" } }));
  const result = await fetchPagosRepPendientes("org-a", params);
  expect(result).toMatchObject({ count: 624, rows: [{ id: "rep-501", factura_numero: "F-501", requiereVerificacion: true }] });
  expect(result.rows[0]).not.toHaveProperty("facturapi_rep_id");
  const [input, init] = fetchMock.mock.calls.at(-1)!;
  const query = new URL(String(input)).searchParams;
  expect(query.get("select")).toContain("facturas!inner");
  expect(query.get("select")).toContain("facturapi_rep_id");
  expect(query.get("organization_id")).toBe("eq.org-a");
  expect(query.get("deleted_at")).toBe("is.null");
  expect(query.get("facturas.deleted_at")).toBe("is.null");
  expect(query.get("facturas.estado")).toBe("neq.Cancelada");
  expect(query.getAll("estado_rep")).toEqual(["in.(Pendiente,Error)", "eq.Error"]);
  expect(query.get("fecha_pago")).toBe("gte.2026-01-01");
  expect(query.get("facturas.or")).toBe('(numero.ilike."%ACME, S.A.%",cliente_nombre.ilike."%ACME, S.A.%")');
  expect(query.get("order")).toBe("facturas(numero).asc,id.asc");
  expect(query.get("offset")).toBe("500");
  expect(query.get("limit")).toBe("20");
  expect(new Headers(init?.headers).get("prefer")).toBe("count=exact");
});

it("mantiene el filtro REP y el orden permitido ante valores de URL desconocidos", async () => {
  fetchMock.mockResolvedValueOnce(new Response("[]", { headers: {
    "content-type": "application/json", "content-range": "*/0",
  } }));
  const result = await fetchPagosRepPendientes("org-a", {
    ...params, search: "", filters: { estado: "Timbrado" }, sortKey: "desconocida",
  });
  expect(result).toEqual({ rows: [], count: 0 });
  const [input] = fetchMock.mock.calls.at(-1)!;
  const query = new URL(String(input)).searchParams;
  expect(query.getAll("estado_rep")).toEqual(["in.(Pendiente,Error)"]);
  expect(query.get("order")).toBe("fecha_pago.asc,id.asc");
});

it("busca y pagina el histórico de REP en PostgREST, incluso después de la fila 500", async () => {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify([{
    id: "rep-501", factura_id: "factura", factura_numero: "F-501",
    cliente_nombre: "ACME", fecha_pago: "2026-10-10", moneda: "MXN", monto: 100,
    timbrado_rep_en: null, rep_cancellation_status: null, folio_rep: "REP-501", uuid_rep: "100%_histórico",
  }]), { headers: { "content-type": "application/json", "content-range": "500-500/525" } }));
  const result = await fetchRepsHistorico("org-a", { ...params, search: "100%_histórico", sortKey: "estado" });
  expect(result).toMatchObject({ count: 525, rows: [{ id: "rep-501", factura_numero: "F-501" }] });
  const [input, init] = fetchMock.mock.calls.at(-1)!;
  const url = new URL(String(input));
  expect(url.pathname).toBe("/rest/v1/v_reps_historico");
  expect(url.searchParams.get("organization_id")).toBe("eq.org-a");
  expect(url.searchParams.get("busqueda")).toBe("ilike.%100\\%\\_histórico%");
  expect(url.searchParams.get("order")).toBe("estado_visible.asc.nullsfirst,id.asc");
  expect(url.searchParams.get("offset")).toBe("500");
  expect(url.searchParams.get("limit")).toBe("20");
  expect(new Headers(init?.headers).get("prefer")).toBe("count=exact");
});
