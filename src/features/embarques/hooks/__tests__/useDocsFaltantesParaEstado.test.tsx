import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDocsFaltantesParaEstado } from "../useDocsFaltantesParaEstado";
import { useResumenDocsDetalle } from "../useEmbarqueDetalleTabsData";

const perfil = vi.hoisted(() => ({ effectiveRole: "coordinador_logistico" }));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => perfil }));
const consultar = vi.hoisted(() => vi.fn<(id: string, estado: string) => Promise<string[]>>());
vi.mock("@/features/embarques/services/docsFaltantes", () => ({ fetchDocsFaltantesParaEstado: consultar }));
vi.mock("../useCierreEmbarque", () => ({
  useValidacionCierre: () => ({ data: { cerrado: false, checks: [{ regla: "docs_completos", ok: true }] } }),
}));

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Proveedor({ children }: PropsWithChildren) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => { consultar.mockReset(); perfil.effectiveRole = "coordinador_logistico"; });

describe("verificación documental", () => {
  it("no solicita ni da por verificados los documentos al consultar el margen como gerente visor", () => {
    perfil.effectiveRole = "gerente_visor";
    const embarque = { id: "emb-1", estado: "Por liquidar" } as Parameters<typeof useResumenDocsDetalle>[0];
    const { result } = renderHook(() => useResumenDocsDetalle(embarque, embarque.estado, []), { wrapper: wrapper() });
    expect(consultar).not.toHaveBeenCalled();
    expect(result.current.sinVerificar?.estado).toBe("sin_permiso");
    expect(result.current.pendientes.documentos).toBeUndefined();
    expect(result.current.pendientes.cierre).toBeUndefined();
  });

  it("distingue consulta pendiente, error y respuesta vacía luego de reintentar", async () => {
    let fallar!: (error: Error) => void;
    consultar.mockImplementationOnce(() => new Promise((_, reject) => { fallar = reject; }))
      .mockResolvedValueOnce([]);
    const { result } = renderHook(() => useDocsFaltantesParaEstado("emb-1", "Entregado"), { wrapper: wrapper() });

    expect(result.current.sinVerificar?.estado).toBe("consultando");
    await waitFor(() => expect(consultar).toHaveBeenCalledOnce());
    await act(async () => fallar(new Error("Failed to fetch")));
    await waitFor(() => expect(result.current.sinVerificar?.estado).toBe("error"));
    const fallo = result.current.sinVerificar;
    if (fallo?.estado !== "error") throw new Error("Se esperaba que la consulta pudiera reintentarse");

    act(fallo.reintentar);
    await waitFor(() => expect(result.current.sinVerificar).toBeUndefined());
    expect(result.current.faltantes).toEqual([]);
    expect(consultar).toHaveBeenCalledTimes(2);
    expect(consultar).toHaveBeenLastCalledWith("emb-1", "Entregado");
  });

  it("no bloquea la verificación cuando no hay un estado destino", () => {
    const { result } = renderHook(() => useDocsFaltantesParaEstado("emb-1", null), { wrapper: wrapper() });
    expect(result.current.sinVerificar).toBeUndefined();
    expect(result.current.faltantes).toEqual([]);
    expect(consultar).not.toHaveBeenCalled();
  });

  it("el resumen y el siguiente cierre esperan la verificación antes de calcular pendientes", async () => {
    consultar.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce(["BL"]);
    const embarque = { id: "emb-1", estado: "Por liquidar" } as Parameters<typeof useResumenDocsDetalle>[0];
    const { result } = renderHook(() => useResumenDocsDetalle(embarque, embarque.estado, []), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.verificacionCierrePendiente?.estado).toBe("error"));
    expect(result.current.pendientes).toEqual({ documentos: undefined, cierre: undefined });
    expect(result.current.docsRequeridos).toBeUndefined();
    const fallo = result.current.verificacionCierrePendiente;
    if (fallo?.estado !== "error") throw new Error("Se esperaba una verificación pendiente");

    act(fallo.reintentar);
    await waitFor(() => expect(result.current.docsFaltantes).toEqual(["BL"]));
    expect(result.current.pendientes).toEqual({ documentos: 1, cierre: 1 });
  });

  it("expone un aviso propio cuando el estado mostrado y el guardado consultan destinos distintos", async () => {
    consultar.mockRejectedValueOnce(new Error("Failed to fetch"));
    const embarque = { id: "emb-1", estado: "En Tránsito" } as Parameters<typeof useResumenDocsDetalle>[0];
    const { result } = renderHook(() => useResumenDocsDetalle(embarque, "Arribo", []), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.avisoDocumentos?.estado).toBe("error"));
    expect(result.current.pendientes.documentos).toBeUndefined();
  });
});
