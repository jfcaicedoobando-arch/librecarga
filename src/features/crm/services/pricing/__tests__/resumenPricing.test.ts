import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOTE_PAGINADO } from "@/lib/supabase/paginado";
import { listarTarifasTerrestresSugeridas } from "../tarifasTerrestresSugeridas";
import { obtenerResumenPricing } from "../resumenPricing";

const mocks = vi.hoisted(() => ({ from: vi.fn(), or: vi.fn(), select: vi.fn(), eq: vi.fn(), is: vi.fn(), neq: vi.fn(), order: vi.fn(), range: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
beforeEach(() => {
  vi.resetAllMocks();
  for (const method of [mocks.from, mocks.or, mocks.select, mocks.eq, mocks.is, mocks.neq, mocks.order]) method.mockReturnValue(mocks);
  mocks.range.mockResolvedValue({ data: [], error: null });
});
describe("obtenerResumenPricing", () => {
  it("acota empresa y conserva filtro soft-delete, exclusión de borradores y límite", async () => {
    await obtenerResumenPricing("org-b");
    expect(mocks.from).toHaveBeenCalledWith("crm_solicitudes_pricing");
    expect(mocks.eq).toHaveBeenCalledWith("organization_id", "org-b");
    expect(mocks.is).toHaveBeenCalledWith("deleted_at", null);
    expect(mocks.neq).toHaveBeenCalledWith("estado", "borrador");
    expect(mocks.range).toHaveBeenCalledWith(0, LOTE_PAGINADO - 1);
  });
  it("incluye la última página y cuenta las cotizadas sin perder su plazo", async () => {
    const fila = { estado: "respondida", created_at: "2026-10-07T00:00:00Z", respondida_at: "2026-10-07T04:00:00Z" };
    mocks.range.mockResolvedValueOnce({ data: Array(LOTE_PAGINADO).fill(fila), error: null })
      .mockResolvedValueOnce({ data: [{ ...fila, estado_bandeja_pricing: "cotizada", vence_at: fila.created_at }], error: null });
    const resumen = await obtenerResumenPricing("org");
    expect(resumen).toMatchObject({ total: LOTE_PAGINADO + 1, respondidas: LOTE_PAGINADO + 1, respondidasATiempo: LOTE_PAGINADO });
    expect(resumen.porEstado).toContainEqual({ estado: "cotizada", etiqueta: "Cotizada", cantidad: 1 });
    expect(mocks.select).toHaveBeenCalledWith(expect.stringContaining("estado_bandeja_pricing"));
  });
  it("rechaza consultar sin empresa antes de acceder a Supabase", async () => {
    await expect(obtenerResumenPricing(null)).rejects.toThrow("Selecciona una empresa");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("propaga el error original para que la UI permita reintentar", async () => {
    const error = new Error("sin conexión");
    mocks.range.mockResolvedValue({ data: null, error });
    await expect(obtenerResumenPricing("org-a")).rejects.toBe(error);
  });
  it("mantiene los conteos, promedio y respuestas a tiempo", async () => {
    mocks.range.mockResolvedValue({ error: null, data: [
      { estado: "respondida", created_at: "2026-10-07T00:00:00Z", respondida_at: "2026-10-07T04:00:00Z", vence_at: "2026-10-07T08:00:00Z" },
      { estado: "respondida", created_at: "2026-10-07T00:00:00Z", respondida_at: "2026-10-07T08:00:00Z", vence_at: "2026-10-07T04:00:00Z" },
      { estado: "enviada", created_at: "2026-10-07T00:00:00Z", respondida_at: null, vence_at: null },
    ] });
    expect(await obtenerResumenPricing("org-a")).toMatchObject({ total: 3, respondidas: 2, horasPromedioRespuesta: 6, respondidasATiempo: 1 });
  });
});

it("deja de pedir páginas al reunir las primeras 20 coincidencias terrestres", async () => {
  const fila = { origen_ciudad: "MEX", destino_ciudad: "GDL", tipo_unidad: "Caja", flete_base: 100 };
  mocks.range.mockResolvedValueOnce({data: Array(20).fill(fila), error: null});
  const c = {submodalidad: "FTL", origenCp: null, destinoCp: null, origenCiudad: "mex", destinoCiudad: "gdl", tipoUnidad: "caja"};
  expect(await listarTarifasTerrestresSugeridas("org", c, "2026-12-20")).toHaveLength(20);
  expect(mocks.range).toHaveBeenCalledExactlyOnceWith(0, 19);
  mocks.range.mockResolvedValueOnce({data: Array(20).fill({...fila, tipo_unidad:"Otro"}), error:null})
    .mockResolvedValueOnce({data:[fila],error:null});
  expect(await listarTarifasTerrestresSugeridas("org", c, "2026-12-20")).toHaveLength(1);
  expect(mocks.range).toHaveBeenLastCalledWith(20, 1019);
});
