import { beforeEach, describe, expect, it, vi } from "vitest";

const chain = {
  select: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  insert: vi.fn(),
  eq: vi.fn(),
  order: vi.fn(),
};
const fromMock = vi.fn((_table: string) => chain);
const registrarActividad = vi.fn().mockResolvedValue(undefined);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => fromMock(table) },
}));
vi.mock("@/services/bitacora/registrar", () => ({
  registrarActividad: (...args: unknown[]) => registrarActividad(...args),
}));

import {
  fetchCatalogoClavesSat,
  insertCatalogoClaveSat,
  updateCatalogoClaveSat,
  deleteCatalogoClaveSat,
} from "../catalogoClavesSat";

const payload = {
  patron: "Flete marítimo",
  clave_sat: "78101500",
  activo: true,
  tipo_iva: "gravado_16",
  tasa_iva_default: 0.16,
  clave_unidad_sat: "E48",
};

function resetChain(result: { data: unknown; error: null }) {
  chain.select.mockReset().mockReturnValue(chain);
  chain.update.mockReset().mockReturnValue(chain);
  chain.delete.mockReset().mockReturnValue(chain);
  chain.insert.mockReset().mockResolvedValue(result);
  chain.eq.mockReset().mockImplementation(() => {
    const p = Promise.resolve(result);
    return Object.assign(p, chain);
  });
  chain.order.mockReset().mockResolvedValue(result);
}

beforeEach(() => {
  fromMock.mockClear();
  registrarActividad.mockClear();
  resetChain({ data: [], error: null });
});

describe("catalogoClavesSat · tenant scoping", () => {
  it("fetchCatalogoClavesSat filtra por organization_id", async () => {
    const row = {
      id: "c1",
      organization_id: "org-1",
      patron: "Flete",
      clave_sat: "78101500",
      activo: true,
      tipo_iva: "gravado_16",
      clave_unidad_sat: "E48",
      nombre_unidad: "Servicio",
    };
    resetChain({ data: [row], error: null });
    const rows = await fetchCatalogoClavesSat("org-1");
    expect(rows).toEqual([row]);
    expect(fromMock).toHaveBeenCalledWith("catalogo_claves_sat");
    expect(chain.eq).toHaveBeenCalledWith("organization_id", "org-1");
    expect(chain.order).toHaveBeenCalledWith("patron", { ascending: true });
  });

  it("insertCatalogoClaveSat inserta con organization_id", async () => {
    await insertCatalogoClaveSat("org-1", payload);
    expect(chain.insert).toHaveBeenCalledWith({ organization_id: "org-1", ...payload });
    expect(registrarActividad).toHaveBeenCalledOnce();
  });

  it("updateCatalogoClaveSat filtra por id y organization_id", async () => {
    await updateCatalogoClaveSat("org-1", "c1", payload);
    expect(chain.update).toHaveBeenCalledWith(payload);
    expect(chain.eq).toHaveBeenNthCalledWith(1, "id", "c1");
    expect(chain.eq).toHaveBeenNthCalledWith(2, "organization_id", "org-1");
    expect(registrarActividad).toHaveBeenCalledOnce();
  });

  it("deleteCatalogoClaveSat filtra por id y organization_id", async () => {
    await deleteCatalogoClaveSat("org-1", "c1");
    expect(chain.delete).toHaveBeenCalledOnce();
    expect(chain.eq).toHaveBeenNthCalledWith(1, "id", "c1");
    expect(chain.eq).toHaveBeenNthCalledWith(2, "organization_id", "org-1");
    expect(registrarActividad).toHaveBeenCalledOnce();
  });
});
