import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createWrapper } from "@/test/utils/queryWrapper";

const state = vi.hoisted(() => ({ organizationId: "org-1" as string | null }));
const svc = vi.hoisted(() => ({
  fetchCatalogoClavesSat: vi.fn(),
  insertCatalogoClaveSat: vi.fn(),
  updateCatalogoClaveSat: vi.fn(),
  deleteCatalogoClaveSat: vi.fn(),
}));

vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: state.organizationId }),
}));
vi.mock("@/features/configuracion/services/catalogoClavesSat", () => svc);
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
}));

import { useCatalogoClavesSATController } from "../useCatalogoClavesSATController";

const draft = {
  patron: " Maniobra ",
  clave_sat: " 78101800 ",
  activo: true,
  tipo_iva: "gravado_16" as const,
  clave_unidad_sat: "E48",
};

beforeEach(() => {
  vi.clearAllMocks();
  state.organizationId = "org-1";
  svc.fetchCatalogoClavesSat.mockResolvedValue([]);
  svc.insertCatalogoClaveSat.mockResolvedValue(undefined);
  svc.updateCatalogoClaveSat.mockResolvedValue(undefined);
  svc.deleteCatalogoClaveSat.mockResolvedValue(undefined);
});

describe("useCatalogoClavesSATController", () => {
  it("propaga organizationId en fetch, add, update y delete", async () => {
    svc.fetchCatalogoClavesSat.mockResolvedValueOnce([
      {
        id: "r1",
        organization_id: "org-1",
        patron: "Flete",
        clave_sat: "78101800",
        activo: true,
        tipo_iva: "tasa_0",
        clave_unidad_sat: "E48",
        nombre_unidad: "Servicio",
      },
      {
        id: "r2",
        organization_id: "org-1",
        patron: "Legacy",
        clave_sat: "78101801",
        activo: true,
        tipo_iva: "invalido",
        clave_unidad_sat: "E48",
        nombre_unidad: null,
      },
    ]);
    const { result } = renderHook(() => useCatalogoClavesSATController(), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(svc.fetchCatalogoClavesSat).toHaveBeenCalledWith("org-1");
    expect(result.current.rows.map((r) => r.tipo_iva)).toEqual(["tasa_0", "gravado_16"]);

    await act(async () => {
      await result.current.addMut.mutateAsync(draft);
      await result.current.updateMut.mutateAsync({ id: "c1", d: draft });
      await result.current.deleteMut.mutateAsync("c1");
    });

    expect(svc.insertCatalogoClaveSat).toHaveBeenCalledWith("org-1", expect.objectContaining({ patron: "Maniobra" }));
    expect(svc.updateCatalogoClaveSat).toHaveBeenCalledWith("org-1", "c1", expect.objectContaining({ clave_sat: "78101800" }));
    expect(svc.deleteCatalogoClaveSat).toHaveBeenCalledWith("org-1", "c1");
  });

  it("no consulta ni muta sin organización activa", async () => {
    state.organizationId = null;
    const { result } = renderHook(() => useCatalogoClavesSATController(), {
      wrapper: createWrapper(),
    });
    expect(svc.fetchCatalogoClavesSat).not.toHaveBeenCalled();
    await expect(result.current.addMut.mutateAsync(draft)).rejects.toThrow("Sin organización");
    await expect(result.current.updateMut.mutateAsync({ id: "c1", d: draft })).rejects.toThrow("Sin organización");
    await expect(result.current.deleteMut.mutateAsync("c1")).rejects.toThrow("Sin organización");
  });
});
