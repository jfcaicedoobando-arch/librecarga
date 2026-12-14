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

vi.mock("../bitacoraEmbarques", () => ({ registrarBitacoraEmbarque: vi.fn() }));
import { fetchBitacoraEmbarque } from "../bitacoraEmbarque";
import { fetchCierreLog } from "../cierre";
import { crearMuchos, sincronizarContenedores } from "../contenedores/crud";
import { listarUsuariosOrgEmbarque } from "../embarqueDirectMutations";
import { fetchGarantiasEmbarque } from "../garantias";
import { cambiosInformativos, deltaAplicado } from "../../domain/deltaTarifas";

const cierre = {
  id: "c", embarque_id: "e", usuario_id: "u", accion: "cerrar", organization_id: "org",
  snapshot: { saldo: 0 }, created_at: "2026-11-01T00:01:00Z",
};
const historial = {
  id: "h", usuario_id: "u", usuario_email: "prueba@example.com", accion: "cambiar_estado",
  detalles: { estado_anterior: "Cerrado", estado_nuevo: "Confirmado" }, created_at: "2026-11-02T00:01:00Z",
};

describe("lecturas de embarques", () => {
  it("mantiene la auditoría de usuario y acota la bitácora a la organización del cierre", async () => {
    mock.setTableResult("cierre_embarque_log", { data: [cierre], error: null });
    mock.setTableResult("bitacora_actividad", { data: [historial, { ...historial, detalles: null }], error: null });
    const logs = await fetchCierreLog("e");
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ accion: "reabrir", origen: "bitacora" });
    expect(logs[1]).toMatchObject({ ...cierre, usuario_email: "prueba@example.com", origen: "log" });
    expect(mock.tableCalls[1].opArgs).toContainEqual(["organization_id", "org"]);
    const eventos = await fetchBitacoraEmbarque("e", null);
    expect(eventos[1].detalles).toEqual({});
  });

  it("rechaza una acción o un snapshot incompatibles con el cierre", async () => {
    mock.setTableResult("cierre_embarque_log", { data: [{ ...cierre, accion: "borrar" }], error: null });
    await expect(fetchCierreLog("e")).rejects.toThrow(/Acción de cierre/);
    mock.setTableResult("cierre_embarque_log", { data: [{ ...cierre, snapshot: "mal" }], error: null });
    await expect(fetchCierreLog("e")).rejects.toThrow(/formato inválido/);
  });

  it("no clasifica una garantía desconocida como liberada", async () => {
    const tabla = "embarque_garantias_contenedor";
    const filas = ["pendiente", "liberado", "depositado", "retenido"].map((estado) => ({ estado }));
    mock.setTableResult(tabla, { data: filas, error: null });
    expect(await fetchGarantiasEmbarque("e")).toEqual(filas);
    mock.setTableResult(tabla, { data: [{ estado: "desconocido" }], error: null });
    await expect(fetchGarantiasEmbarque("e")).rejects.toThrow(/garantía/);
  });

  it("preserva referencias de contenedor de la inserción al editar", async () => {
    const contenedor = {
      numero_contenedor: "C1", tipo_contenedor: "LCL", bl_house: "", peso_kg: 2, volumen_m3: 3, piezas: 1, orden: 1,
    };
    const fila = { ...contenedor, id: "contenedor-1" };
    mock.setTableResult("embarque_contenedores", { data: [fila], error: null });
    expect(await crearMuchos("e", [contenedor])).toEqual([fila]);
    mock.setRpcResult("sincronizar_contenedores_embarque", { data: [fila], error: null });
    expect(await sincronizarContenedores("e", [fila])).toEqual([fila]);
    expect(mock.rpcCalls.at(-1)?.args).toMatchObject({ p_embarque_id: "e" });
  });

  it("maneja el directorio sin miembros de la organización", async () => {
    mock.setRpcResult("crm_usuarios_org", { data: null, error: null });
    expect(await listarUsuariosOrgEmbarque()).toEqual([]);
  });

  it("prioriza un snapshot vacío sobre cambios y conserva el cero frente a cadenas inválidas", () => {
    const cambios = [{ concepto: "Flete", monto_actual: "0.00", moneda: "USD" }];
    expect(deltaAplicado({ costos_refrescados: [], cambios })).toEqual([]);
    expect(deltaAplicado({ cambios })[0].monto_actual).toBe(0);
    expect(cambiosInformativos(cambios)).toEqual(cambiosInformativos({ cambios }));
    expect(cambiosInformativos([{ ...cambios[0], monto_actual: false }])).toEqual([]);
  });
});
