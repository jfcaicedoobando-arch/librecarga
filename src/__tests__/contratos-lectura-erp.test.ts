import { describe, expect, it, vi } from "vitest";
import { fetchDemoLeads } from "@/features/admin/services/demoLeads";
import { fetchUsuariosPortalCliente, fetchUsuariosPortalAgente } from "@/features/admin/services/usuario/portales";
import { fetchCoordinadores } from "@/features/operaciones/services/coordinador";
import { fetchCxpPorPagar, fetchCxpPorCapturar, fetchCarteraPendiente } from "@/features/bandejas/services/bandejas";
import { fetchConceptosCfdi } from "@/features/cxp/services/conceptosCfdiFactura";
import { fetchBitacoraProforma } from "@/features/proformas/services/bitacoraProforma";
import { responderPortalProforma } from "@/features/proformas/services/portalPublico";
import { fetchProveedorContactos, actualizarContactoProveedor } from "@/features/proveedor/services/contactosProveedor";
import { CONTACTO_PROVEEDOR_VACIO } from "@/features/proveedor/domain/contactosProveedor";
import { fetchProveedorDocumentos } from "@/features/proveedor/services/proveedorDocumentos";
import { parseEmbarquesEir, parseProfitArribosEsteMes, parseEmbarquesMesSiguiente } from "@/features/dashboard/domain/parsers/dashboard";

import { fetchAvanceCriterios } from "@/features/crm/services/criteriosEtapa";
import { fetchDocsFaltantesParaEstado } from "@/features/embarques/services/docsFaltantes";
import { loadEmbarqueIdsPorFacturaProveedor } from "@/features/profit/services/estadoResultadosFetch";
import { fetchPortalResumenEmbarques } from "@/features/portal/services/queries";
import { fetchLiquidadoMxnPorMes } from "@/features/comisiones/services/liquidaciones";
import { fetchLiquidacionesPendientes } from "@/features/tesoreria/services/flujoProyectado";

const stub = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), directory: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: stub }));
vi.mock("@/services/userManagement", () => ({ invokeUserManagement: stub.directory }));
vi.mock("@/services/userManagement/invoke", () => ({ invokeUserManagement: stub.directory }));

function consulta(data: unknown) {
  const chain = {
    data, error: null, eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), neq: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
  };
  stub.from.mockReturnValueOnce(chain);
  return chain;
}

describe("Directorio y empresa", () => {
  it("resuelve los correos por usuario, sin intercambiar los dos portales", async () => {
    const row = { id: "m1", user_id: "u1", cliente_id: "c1", clientes: { nombre: "Cliente" } };
    const cliente = consulta([row]);
    const agente = consulta([{ ...row, user_id: "u2", agente_id: "a", costeo_agentes: { nombre: "Agente" } }]);
    stub.directory.mockResolvedValueOnce({ data: [{ id: "u1", email: "c@example.invalid" }] })
      .mockResolvedValueOnce({ data: [{ id: "u2", email: "a@example.invalid" }] });
    expect(await fetchUsuariosPortalCliente("org")).toMatchObject([{ cliente_nombre: "Cliente", email: "c@example.invalid" }]);
    expect(await fetchUsuariosPortalAgente("org")).toMatchObject([{ agente_nombre: "Agente", email: "a@example.invalid" }]);
    for (const q of [cliente, agente]) expect(q.eq).toHaveBeenCalledWith("organization_id", "org");
  });

  it("excluye duplicados y rechaza datos de coordinación ilegibles", async () => {
    const item = { user_id: "u", role: "coordinador_logistico" };
    consulta([item, item]);
    stub.directory.mockResolvedValueOnce({ data: [{ id: "u", full_name: "Andrea" }] });
    expect((await fetchCoordinadores("org")).opciones).toEqual([{ id: "u", nombre: "Andrea", role: item.role }]);
    consulta([item]);
    stub.directory.mockResolvedValueOnce({ data: [{ id: 0, full_name: "Andrea" }] });
    await expect(fetchCoordinadores("org")).rejects.toThrow();
  });

  it("mantiene la consulta de leads vacía y ordenada sin activar la demo", async () => {
    const query = consulta(null);
    expect(await fetchDemoLeads()).toEqual([]);
    expect(query.order).toHaveBeenCalledWith("created_at", { ascending: false });
  });

  it("solo presenta embarques con identificador legible", () => {
    expect(parseEmbarquesMesSiguiente({ embarquesMesSiguiente: [] })).toEqual([]);
    expect(() => parseProfitArribosEsteMes({ profitArribosEsteMes: [null] })).toThrow();
    expect(parseEmbarquesEir({ embarquesEir: [null, { id: 3 }, { id: "e", operador: "Mar" }] }))
      .toEqual([{ id: "e", operador: "Mar", estadoReal: "EIR" }]);
  });
});

describe("Proyecciones y resultados por empresa", () => {
  it("conserva el avance de CRM y los pendientes del embarque", async () => {
    stub.rpc.mockResolvedValueOnce({ data: [{ oportunidad_id: "o", total: 4, cumplidos: 2, obligatorios_pendientes: 1 }] });
    expect((await fetchAvanceCriterios(["o"])).get("o")).toEqual({ total: 4, cumplidos: 2, obligatoriosPendientes: 1 });
    stub.rpc.mockResolvedValueOnce({ data: ["BL"] });
    expect(await fetchDocsFaltantesParaEstado("e", "Entregado")).toEqual(["BL"]);
    stub.rpc.mockResolvedValueOnce({ data: [{ estado: "Tránsito", total: 1 }] });
    consulta([{ id: "e" }]);
    consulta([]);
    expect(await fetchPortalResumenEmbarques(["cliente"], "2026-12-10", "2026-12-14"))
      .toMatchObject({ distribucion: [{ total: 1 }], recientes: [{ id: "e" }], arribos: [] });
  });

  it("refleja la asociación de la factura y no inventa vínculos", async () => {
    consulta([{ id: "a", embarque_id: "e" }, { id: "b", embarque_id: null }]);
    expect(await loadEmbarqueIdsPorFacturaProveedor(["a", "b"])).toEqual(new Map([["a", "e"]]));
  });

  it("separa liquidaciones pagadas del mes y no proyecta las canceladas", async () => {
    const mes = consulta([{ total_mxn: 0.1 }, { total_mxn: 0.2 }]);
    expect(await fetchLiquidadoMxnPorMes("2026-12")).toBe(0.3);
    expect(mes.lt).toHaveBeenCalledWith("fecha_pago", "2027-01-01");
    const pendientes = consulta([{ id: "l", total_mxn: 250 }]);
    expect(await fetchLiquidacionesPendientes("org")).toEqual([{ id: "l", total_mxn: 250 }]);
    expect(pendientes.neq).toHaveBeenCalledWith("estado", "Cancelada");
    expect(pendientes.eq).toHaveBeenCalledWith("organization_id", "org");
  });
});

describe("Movimientos y respuestas documentales", () => {
  it("conserva la factura por pagar y separa los conceptos aún sin aplicación", async () => {
    stub.rpc.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: 0 });
    expect(await fetchCxpPorCapturar()).toEqual([]);
    expect(await fetchCarteraPendiente()).toEqual({ rows: [], total: 0, truncado: false });
    const row = { id: "factura", saldo: 20.36 };
    stub.rpc.mockResolvedValueOnce({ data: [row] });
    expect(await fetchCxpPorPagar()).toEqual([row]);
    const q = consulta([{ monto: 20.36 }]);
    expect(await fetchConceptosCfdi("factura")).toEqual([{ monto: 20.36 }]);
    expect(q.eq).toHaveBeenCalledWith("proveedor_factura_id", "factura");
    expect(q.is).toHaveBeenCalledWith("concepto_costo_id", null);
  });

  it("requiere que el acuse de proforma coincida con la decisión", async () => {
    const acuse = { id: "proforma", estado_cliente: "rechazada", respondida_at: "2026-06-01T03:00:00Z" };
    stub.rpc.mockResolvedValueOnce({ data: acuse }).mockResolvedValueOnce({ data: acuse });
    await expect(responderPortalProforma("token", "aceptada")).rejects.toThrow("confirmar");
    expect(await responderPortalProforma("token", "rechazada", "Importe incorrecto")).toEqual(acuse);
  });

  it("acepta detalles históricos nulos y rechaza un arreglo como detalle", async () => {
    consulta([{ detalles: null }, { detalles: { motivo: "Corrección" } }]);
    expect(await fetchBitacoraProforma("p")).toEqual([{ detalles: {} }, { detalles: { motivo: "Corrección" } }]);
    consulta([{ detalles: [] }]);
    await expect(fetchBitacoraProforma("p")).rejects.toThrow();
  });

  it("comprueba vigencia de contactos y rechaza guardar sobre un registro cambiado", async () => {
    const q = consulta([{ id: "contacto" }]);
    expect(await fetchProveedorContactos("p")).toEqual([{ id: "contacto" }]);
    expect(q.is).toHaveBeenCalledWith("deleted_at", null);
    const form = { ...CONTACTO_PROVEEDOR_VACIO, nombre: "Lucía" };
    const update = consulta([]);
    await expect(actualizarContactoProveedor({ id: "contacto", form, expectedUpdatedAt: "antes" })).rejects.toThrow();
    expect(update.eq).toHaveBeenCalledWith("updated_at", "antes");
    consulta([{ id: "contacto" }]);
    await expect(actualizarContactoProveedor({ id: "contacto", form })).resolves.toBeUndefined();
  });

  it("no muestra un expediente parcial con documentos de tipo desconocido", async () => {
    consulta([{ tipo: "Contrato" }]);
    expect(await fetchProveedorDocumentos("p")).toEqual([{ tipo: "Contrato" }]);
    consulta([{ tipo: "Contrato" }, { tipo: "XXX" }]);
    await expect(fetchProveedorDocumentos("p")).rejects.toThrow();
  });
});
