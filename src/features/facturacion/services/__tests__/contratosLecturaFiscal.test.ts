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

import { fetchClientesFiscalOpts } from "../clientesFiscalOpts";
import { fetchContactosClienteEnvio } from "../contactosClienteEnvio";
import { fetchFacturasListado } from "../facturasCrud";
import { fetchProformasListas } from "../proformasListas";
import { listarSustitutas } from "../sustitutasDeFactura";

describe("contratos de lectura fiscal", () => {
  it("conserva el folio numérico de la sustituta y restringe la consulta al documento original", async () => {
    const fila = { id: "fs", numero: "F-2", folio_fiscal: 2, estado: "Emitida" };
    mock.setTableResult("facturas", { data: [fila], error: null });
    expect(await listarSustitutas("f1")).toEqual([fila]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["sustituye_a", "f1"]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["deleted_at", null]);
  });

  it("prefiere el correo fiscal sobre el operativo aun cuando el operativo es más reciente", async () => {
    const email = "fiscal@example.com";
    mock.setTableResult("clientes", { data: { email }, error: null });
    mock.setTableResult("contactos_cliente", { data: [
      { id: "c1", email: "operaciones@example.com", tipo: "Operativo" },
      { id: "c2", email: null, tipo: "Facturación" },
    ], error: null });
    const result = await fetchContactosClienteEnvio("c");
    expect(result.emailSugerido).toBe(email);
    expect(result.contactos).toHaveLength(1);
    expect(result.consultaIncompleta).toBe(false);
  });

  it("no ofrece proformas facturadas o canceladas y respeta el filtro de organización", async () => {
    mock.setTableResult("proformas", { data: [], error: null });
    expect(await fetchProformasListas("org")).toEqual([]);
    expect(mock.tableCalls[0].opArgs).toEqual(expect.arrayContaining([
      ["estado_cliente", "aceptada"], ["estado_proforma", "facturada"], ["estado_proforma", "cancelada"],
      ["organization_id", "org"], ["deleted_at", null], ["factura_id", null],
    ]));
  });

  it("conserva los días de crédito de cero y una bandeja sin facturas", async () => {
    const cliente = { id: "c", dias_credito: 0 };
    mock.setTableResult("clientes", { data: [cliente], error: null });
    expect(await fetchClientesFiscalOpts()).toEqual([cliente]);
    mock.setRpcResult("facturas_listado", { data: [], error: null });
    expect(await fetchFacturasListado({ organizationId: "org" })).toEqual({ data: [], count: 0 });
  });

  it("FIN-H1: pagina clientes fiscales más allá de 1000 con orden determinista por id", async () => {
    const p1 = Array.from({ length: 1000 }, (_, i) => ({ id: `c-${i}`, nombre: "A" }));
    const p2 = [{ id: "c-1000", nombre: "Z" }];
    mock.setTableResultOnce("clientes", { data: p1, error: null });
    mock.setTableResultOnce("clientes", { data: p2, error: null });
    const res = await fetchClientesFiscalOpts();
    expect(res).toHaveLength(1001);
    expect(mock.tableCalls[0].ops).toContain("range");
    expect(mock.tableCalls[0].opArgs).toContainEqual(["id", { ascending: true }]);
  });
});
