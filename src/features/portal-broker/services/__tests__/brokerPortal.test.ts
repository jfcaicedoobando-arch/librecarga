import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcMock } }));

import {
  altaProspecto,
  buscarEmpresa,
  misComisiones,
  misEmpresas,
  misOrganizaciones,
  misSolicitudes,
  solicitarEmpresa,
} from "../brokerPortal";
import { empresaVacia } from "../../domain/altaProspecto";

describe("brokerPortal service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcMock.mockReset();
  });

  it("llama cada RPC del portal de brokers y recorta espacios al solicitar empresa", async () => {
    rpcMock.mockResolvedValueOnce({ data: { total: 501, filas: [{ id: "e1", organizacion: "Org A", nombre: "Emp 1", estado: "Cliente", oportunidades: [] }] }, error: null });
    await expect(misEmpresas(10)).resolves.toMatchObject({ total: 501, filas: [{ nombre: "Emp 1" }] });
    expect(rpcMock).toHaveBeenCalledWith("broker_mis_empresas_pagina", { p_pagina: 10 });

    rpcMock.mockResolvedValueOnce({ data: [{ broker_id: "b1", organizacion: "Org A" }], error: null });
    await expect(misOrganizaciones()).resolves.toEqual([{ broker_id: "b1", organizacion: "Org A" }]);

    rpcMock.mockResolvedValueOnce({ data: [], error: null });
    await buscarEmpresa("b1", "acme");
    expect(rpcMock).toHaveBeenCalledWith("broker_buscar_empresa", { p_broker_id: "b1", p_texto: "acme" });

    rpcMock.mockResolvedValueOnce({ error: null });
    await solicitarEmpresa("b1", "e1", { rol_contacto: " Director ", relacion: " Cliente ", tiempo_cierre: " 15d " });
    expect(rpcMock).toHaveBeenCalledWith("broker_solicitar_empresa", {
      p_broker_id: "b1", p_empresa_id: "e1",
      p_rol_contacto: "Director", p_relacion: "Cliente", p_tiempo_cierre: "15d",
    });

    rpcMock.mockResolvedValueOnce({ error: null });
    await altaProspecto("b1", { ...empresaVacia(), nombre: "ACME" }, []);
    expect(rpcMock).toHaveBeenCalledWith("broker_alta_prospecto", expect.objectContaining({ p_broker_id: "b1" }));

    rpcMock.mockResolvedValueOnce({ data: { total: 101, filas: [] }, error: null });
    await expect(misSolicitudes(3)).resolves.toEqual({ total: 101, filas: [] });
    expect(rpcMock).toHaveBeenCalledWith("broker_mis_solicitudes_pagina", { p_pagina: 3 });

    const totales = { pendiente: 5010, liquidado: 0, pagado: 0 };
    rpcMock.mockResolvedValueOnce({ data: { total: 501, filas: [], totales }, error: null });
    await expect(misComisiones(11)).resolves.toEqual({ total: 501, filas: [], totales });
    expect(rpcMock).toHaveBeenCalledWith("broker_mis_comisiones_pagina", { p_pagina: 11 });
  });

  it("propaga errores RPC sin ocultarlos", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: new Error("LC_BROKER_FORBIDDEN") });
    await expect(misEmpresas()).rejects.toThrow("LC_BROKER_FORBIDDEN");
  });
});
