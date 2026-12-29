import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";

const io = vi.hoisted(() => ({
  crear: vi.fn(), persistir: vi.fn(), vincular: vi.fn(), notifyError: vi.fn(), costosIs: vi.fn(),
  costos: [] as Array<{ id: string; concepto: string; moneda: string; monto: number; proveedor_id: string | null }>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: vi.fn((table: string) => {
    const query = { select: vi.fn(), eq: vi.fn(), is: table === "conceptos_costo" ? io.costosIs : vi.fn(), in: vi.fn() };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.is.mockReturnValue(query);
    query.in.mockResolvedValue({ data: table === "conceptos_costo" ? io.costos : [], error: null });
    return query;
  }),
  rpc: vi.fn(() => { throw new Error("RPC no permitido en esta prueba local"); }),
} }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: io.notifyError, notifySuccess: vi.fn() }));
vi.mock("@/features/cxp/services", () => ({ buscarFacturaDuplicadaFolio: vi.fn().mockResolvedValue(null) }));
vi.mock("../useNuevaFacturaProveedorForm.dup", () => ({
  buscarCfdiDuplicado: vi.fn().mockResolvedValue({ estado: "no_existe" }), describirFacturaExistente: vi.fn(),
}));
vi.mock("../useNuevaFacturaProveedorForm.sideEffects", () => ({
  uploadCfdiSafe: vi.fn(), persistirConceptosCfdiSafe: io.persistir,
  vincularSafe: io.vincular, aprenderAliasProveedorSafe: vi.fn(), buildFacturaSuccessDescription: vi.fn(),
}));
import { runSubmit } from "../useNuevaFacturaProveedorForm.submit";
import { initialValues } from "../useNuevaFacturaProveedorForm.helpers";

beforeEach(() => {
  vi.clearAllMocks();
  io.crear.mockResolvedValue({ id: "f1" });
  io.costos = [{ id: "c1", concepto: "Flete", moneda: "MXN", monto: 20.44, proveedor_id: "p1" }];
});

function capturarConCostos(moneda: "EUR" | "MXN") {
  const vinculos = Object.fromEntries(io.costos.map(({ id, concepto }) => [id, {
    embarqueId: "e1", descripcion: concepto, monto: 1, montoOriginal: 1, monedaBase: moneda,
  }]));
  const total = io.costos.length;
  return runSubmit({
    values: { ...initialValues(), provId: "p1", folio: "REV-1", moneda, tc: "20.44",
      categoriaId: "cat", subtotal: String(total) },
    total, userId: "u1", organizationId: "org", pendingCfdi: null,
    cfdiConceptos: [{ descripcion: "Flete", cantidad: 1, importe: total, iva: 0, ieps: 0 }],
    vinculos,
    embarqueAdHoc: null, crearMutateAsync: io.crear, setFolioError: vi.fn(),
  });
}

describe("auditoría 133 · guardado sin efectos parciales", () => {
  it("rechaza EUR/MXN antes de crear cabecera, conceptos o vínculos", async () => {
    const result = await capturarConCostos("EUR");
    expect(result).toEqual({ ok: false, facturaId: null });
    expect(io.costosIs).toHaveBeenCalledExactlyOnceWith("deleted_at", null);
    expect(io.crear).not.toHaveBeenCalled();
    expect(io.persistir).not.toHaveBeenCalled();
    expect(io.vincular).not.toHaveBeenCalled();
    expect(io.notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({
      description: expect.stringContaining("EUR/MXN"),
    }));
  });

  it("rechaza toda la captura si entre sus costos hay uno de otro proveedor", async () => {
    io.costos.push({ id: "c2", concepto: "Maniobras", moneda: "MXN", monto: 20.44, proveedor_id: "p2" });

    await expect(capturarConCostos("MXN")).resolves.toEqual({ ok: false, facturaId: null });
    expect(io.crear).not.toHaveBeenCalled();
    expect(io.persistir).not.toHaveBeenCalled();
    expect(io.vincular).not.toHaveBeenCalled();
    expect(io.notifyError).toHaveBeenCalledExactlyOnceWith(undefined, expect.objectContaining({
      error: expect.any(ReglaNegocioError),
      description: expect.stringMatching(/Maniobras.*proveedor/i),
    }));
  });

  it("envía el vínculo cuando el costo y la factura tienen el mismo proveedor", async () => {
    await expect(capturarConCostos("MXN")).resolves.toEqual({ ok: true, facturaId: "f1" });
    expect(io.crear).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      proveedor_id: "p1",
      vinculosAtomicos: [{ concepto_costo_id: "c1", descripcion: "Flete", monto: 1 }],
    }));
    expect(io.notifyError).not.toHaveBeenCalled();
  });
});
