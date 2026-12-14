import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
});

const directorio = vi.hoisted(() => vi.fn());
vi.mock("@/services/userManagement/invoke", () => ({ invokeUserManagement: directorio }));
vi.mock("@/services/bitacora/registrar", () => ({ registrarActividad: vi.fn() }));
vi.mock("@/features/facturacion/services", () => ({ fetchEstadoCuenta: async () => [] }));

import { fetchClienteDocumentos } from "../clienteDocumentos";
import { fetchClientUsers } from "../usuarios";
import { updateCliente } from "../crud";
import { fetchClienteFinancials } from "../financials";
import { fetchClientesPaginados } from "../listado";
import { createClientesLote } from "../importLote";

describe("contratos de lectura del cliente", () => {
  it("pagina con el total remoto y distingue RFC genéricos por identificador", async () => {
    const fila = { id: "a", nombre: "Cliente", rfc: "XAXX010101000", total_count: 7,
      total_embarques: 3, total_cotizaciones: 2, deuda_pendiente: "14.50" };
    mock.setRpcResult("clientes_listado", { data: [fila, fila, { ...fila, id: "b" }], error: null });
    const { data, count } = await fetchClientesPaginados({ organizationId: "org", page: 1, pageSize: 5, search: "" });
    expect(count).toBe(7);
    expect(data.map(r => r.id)).toEqual(["a", "b"]);
    expect(data[0].deuda_pendiente).toBe(14.5);
    expect(mock.rpcCalls[0].args).toMatchObject({ p_organization_id: "org", p_offset: 5, p_limit: 5 });
  });

  it("reconoce el catálogo de documentos y bloquea categorías ajenas al catálogo", async () => {
    const documento = { id: "d", cliente_id: "c", tipo: "Constancia de situación fiscal" };
    mock.setTableResult("cliente_documentos", { data: [documento], error: null });
    expect(await fetchClienteDocumentos("c")).toEqual([documento]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["cliente_id", "c"]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["deleted_at", null]);
    mock.setTableResult("cliente_documentos", { data: [{ ...documento, tipo: "Inválido" }], error: null });
    await expect(fetchClienteDocumentos("c")).rejects.toThrow();
  });

  it("conserva los vínculos del portal sin exponer otros campos de la respuesta", async () => {
    const enlace = {
      id: "l", user_id: "u", cliente_id: "c", organization_id: "org", created_at: null,
      email: "prueba@example.com", last_sign_in_at: null, email_confirmed_at: null,
    };
    directorio.mockResolvedValueOnce({ data: [{ ...enlace, extra: "interno" }] });
    expect(await fetchClientUsers("c")).toEqual([enlace]);
    expect(directorio).toHaveBeenCalledWith({ action: "list-clients", cliente_id: "c" });
    directorio.mockResolvedValueOnce({ data: [{ ...enlace, organization_id: null }] });
    await expect(fetchClientUsers("c")).rejects.toThrow();
  });

  it("no confirma cambios en conflicto aunque el UPDATE no devuelva error", async () => {
    mock.setTableResult("clientes", { data: [], error: null });
    await expect(updateCliente("c", { nombre: "Prueba" }, "marca")).rejects.toThrow();
    expect(mock.tableCalls[0].opArgs).toContainEqual(["updated_at", "marca"]);
  });

  it("cuenta únicamente las altas confirmadas por la RPC y respeta los duplicados", async () => {
    const alta = { id: "c", nombre: "PRUEBA" };
    mock.setTableResult("clientes", { data: [], error: null });
    mock.setRpcResult("crear_clientes", { data: [alta], error: null });
    const avance = vi.fn();
    const cliente = { nombre: alta.nombre };
    expect(await createClientesLote([cliente, cliente], avance)).toEqual({ creados: [alta], omitidos: 1 });
    expect(avance).toHaveBeenCalledWith(1);
  });

  it("usa la utilidad del cliente solicitado y conserva las exclusiones sin tipo de cambio", async () => {
    mock.setRpcResult("profit_por_cliente", { error: null, data: [
      { cliente_id: "otro", venta_mxn: 900 },
      { cliente_id: "c", venta_mxn: 1525, costo_mxn: 500, embarques_sin_tc: 1 },
    ] });
    expect(await fetchClienteFinancials("c")).toMatchObject({ profitMXN: 1025, embarquesSinTc: 1 });
  });
});
