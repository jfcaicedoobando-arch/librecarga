import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSoftDeleteReadMock } = await import("@/services/__tests__/_softDeleteReadMock");
  return createSoftDeleteReadMock();
});
const deps = vi.hoisted(() => ({ reales: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("../reconciliacionCostos", () => ({ fetchReconciliacionEmbarque: deps.reales }));
vi.mock("../internoEmbarque", () => ({ obtenerEmbarqueInterno: vi.fn() }));
vi.mock("@/features/cotizacion/services/versionado", () => ({ obtenerCostosCotizacionVersion: vi.fn() }));

import { obtenerReconciliacion3Columnas } from "../reconciliacion3Columnas";
import { generarCsvReconciliacion3C } from "../reconciliacion3Columnas.csv";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";

const rpc = "atribucion_costos_conciliacion";
const origen = "00000000-0000-4000-8000-000000000140";
const real = "00000000-0000-4000-8000-000000000141";
const ajuste = "00000000-0000-4000-8000-000000000142";
const sustituido = "00000000-0000-4000-8000-000000000223";
const destino = "00000000-0000-4000-8000-000000000222";
const mapa = { origen, tcUsd: 17, tcEur: null, costosOrigen: [real, ajuste], costosSustituidos: [sustituido] };
const factura = (monto: number, tc: number | null) => ({ monto_original: monto, moneda: "USD", tipo_cambio_usd: tc });

beforeEach(() => {
  mock.reset();
  setAuthSnapshot({ userId: "u-test", organizationId: "org-test", role: "admin", effectiveRole: "admin", email: null, organizationName: null });
  syncActiveOrganizationScope({ userId: "u-test", organizationId: "org-test" });
  mock.queue("embarques", { cotizacion_id: null, organization_id: "org-test", tipo_cambio_usd: 24, tipo_cambio_eur: 30 });
  deps.reales.mockReset();
});

describe("conciliación de una fusión complementaria", () => {
  it("sustituye sólo el presupuesto señalado y valora las dos compras con su propio tipo de cambio", async () => {
    mock.setRpcResult(rpc, { data: mapa, error: null });
    deps.reales.mockResolvedValueOnce([
      { concepto_costo_id: real, concepto: " Flete ", moneda: "USD", cotizado: 90, facturas: [factura(100, 20)] },
      { concepto_costo_id: ajuste, concepto: "Ajuste", moneda: "USD", cotizado: 10, facturas: [factura(10, 20)], ajuste_presupuestario: true },
      { concepto_costo_id: "ajeno", concepto: "Costo fuera del mapa", moneda: "USD", cotizado: 80, facturas: [] },
    ]).mockResolvedValueOnce([
      { concepto_costo_id: sustituido, concepto: "Flete", moneda: "USD", cotizado: 90, facturas: [] },
      { concepto_costo_id: "se-conserva", concepto: "Flete", moneda: "USD", cotizado: 90,
        facturas: [factura(90, null), { ...factura(15, 20), estatus_pago: "Borrador" }] },
    ]);
    const result = await obtenerReconciliacion3Columnas(destino, undefined, true);
    expect(result).toMatchObject({
      complementaria: true,
      tiene_cotizacion: false,
      version_aceptada: null,
      filas: [
        { concepto: "Flete", moneda: "MXN", cotizado: 3690, real: 4160, pendiente_tc: false, sin_factura: false },
        { concepto: "Ajuste", moneda: "MXN", cotizado: 170, real: 0 },
      ],
      resumen: { total_cotizado: 3860, total_real: 4160 },
    });
    expect(mock.rpcCalls).toEqual([{ fn: rpc, args: { p_embarque_id: destino } }]);
    expect(generarCsvReconciliacion3C(result.filas, true)).toContain("Presupuesto");
    expect(generarCsvReconciliacion3C(result.filas, true)).not.toContain("Refrescado");
  });

  it("califica como pendiente un presupuesto sin TC que sí tiene compra valuada", async () => {
    mock.setRpcResult(rpc, { data: { ...mapa, tcUsd: null }, error: null });
    deps.reales.mockResolvedValueOnce([
      { concepto_costo_id: real, concepto: "Flete", moneda: "USD", cotizado: 90, facturas: [factura(100, 20)] },
    ]).mockResolvedValueOnce([]);
    const result = await obtenerReconciliacion3Columnas(destino, undefined, true);
    expect(result.filas).toMatchObject([{ real: 2000, pendiente_tc: true, clasificacion: "pendiente" }]);
    expect(generarCsvReconciliacion3C(result.filas, true)).toContain("Pendiente de tipo de cambio");
  });

  it("no vuelve a la lectura física si no recibe el mapa de una fusión confirmada", async () => {
    mock.setRpcResult(rpc, { data: null, error: null });
    await expect(obtenerReconciliacion3Columnas(destino, undefined, true)).rejects.toThrow(/atribución aprobada/);
    expect(deps.reales).not.toHaveBeenCalled();
  });

  it("propaga un error de autorización sin consultar costos", async () => {
    const error = { message: "Acceso denegado" };
    mock.setRpcResult(rpc, { data: null, error });
    await expect(obtenerReconciliacion3Columnas(destino, undefined, true)).rejects.toEqual(error);
    expect(deps.reales).not.toHaveBeenCalled();
  });
});
