import { beforeEach, expect, it, vi } from "vitest";
import { fetchNotificaciones } from "@/features/notificaciones/services/notificacionesInternas";
import { fetchNotificacionesCliente } from "../notificaciones";
import { fetchPortalFacturas } from "../queriesFacturas";

const m = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: m.supabase }));
beforeEach(() => m.resetResults());
function filas(tabla: string, data: unknown[]) {
  m.setTableResultOnce(tabla, { data, error: null });
}

it("OP116-005: lista y detalle distinguen pago histórico, parcial y liquidado", async () => {
  filas("facturas", [
    ...["A", "B", "C"].map((id) => ({ id, estado: "Pagada" })),
    { id: "D", estado: "Emitida", embarque_id: "emb" },
  ]);
  filas("embarques", [{ id: "emb", expediente: "EXP-12" }]);
  m.setRpcResult("portal_saldos_facturas_pagadas", { error: null, data: [
    { factura_id: "C", saldo: 0, pagado: 900, notas_credito: 100 },
    { factura_id: "A", saldo: 1000, pagado: 0, notas_credito: 0 },
    { factura_id: "B", saldo: 999, pagado: 0, notas_credito: 1 },
  ] });
  const lista = await fetchPortalFacturas(["cliente"]);
  expect(lista.map((f) => f.estado)).toEqual(["Emitida", "Parcialmente pagada", "Pagada", "Emitida"]);
  expect(lista[3].embarque_expediente).toBe("EXP-12");
  expect(m.rpcCalls).toEqual([{ fn: "portal_saldos_facturas_pagadas", args: { p_factura_ids: ["A", "B", "C"] } }]);
});

it("OP116-005: si falta el resumen se pide recargar en lugar de confirmar Pagada", async () => {
  filas("facturas", [{ id: "A", estado: "Pagada" }]);
  m.setRpcResult("portal_saldos_facturas_pagadas", { error: null, data: [] });
  await expect(fetchPortalFacturas(["cliente"])).rejects.toThrow("Actualiza el listado");
});

it.each(["cliente", "internas"])("OP116-006: %s conserva el aviso 51 pendiente sin repetir el más reciente", async (tipo) => {
  const cliente = tipo === "cliente";
  const tabla = "notificaciones_" + tipo;
  const recientes = Array.from({ length: 50 }, (_, i) => ({
    id: String(i), leida_at: i ? "2026-10-01" : null, leida: Boolean(i),
  }));
  filas(tabla, recientes);
  filas(tabla, [recientes[0], { id: "anterior", leida_at: null, leida: false }]);
  const lista = cliente ? await fetchNotificacionesCliente() : await fetchNotificaciones("usuario", "org");
  expect(lista).toHaveLength(51);
  expect(lista.at(-1)?.id).toBe("anterior");
  const consulta = m.tableCalls[1];
  expect(consulta.opArgs).toContainEqual(cliente ? ["leida_at", null] : ["leida", false]);
  if (!cliente) expect(consulta.opArgs).toEqual(expect.arrayContaining([["organization_id", "org"], ["usuario_id", "usuario"]]));
});

it("OP116-006: falla la consulta de pendientes sin reducir el contador a cero", async () => {
  filas("notificaciones_cliente", Array.from({ length: 50 }, (_, id) => ({ id, leida_at: "2026-12-09" })));
  m.setTableResult("notificaciones_cliente", { data: null, error: new Error("Pendientes inaccesibles") });
  await expect(fetchNotificacionesCliente()).rejects.toThrow("Pendientes inaccesibles");
});

it.each(["cliente", "internas"])("%s limita la bandeja abierta y permite paginar pendientes", async tipo => {
  const leer = (pagina: number) => tipo === "cliente"
    ? fetchNotificacionesCliente(pagina) : fetchNotificaciones("usuario", "org", pagina);
  filas("notificaciones_" + tipo, Array.from({ length: 50 }, (_, id) => ({ id })));
  await leer(-1);
  expect(m.tableCalls).toHaveLength(1);
  filas("notificaciones_" + tipo, [{ id: "antigua" }]);
  expect(await leer(1)).toEqual([{ id: "antigua" }]);
  expect(m.tableCalls[1].opArgs).toContainEqual([50, 99]);
  expect(m.tableCalls[1].opArgs).toContainEqual(tipo === "cliente" ? ["leida_at", null] : ["leida", false]);
});
