import { describe, expect, it, vi } from "vitest";
import { capturarFacturaEntrante } from "../facturasEntrantesCaptura";
import { programarPagoProveedor } from "../programarPagoProveedor";

const mock = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), activity: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock }));
vi.mock("@/services/bitacora/registrar", () => ({ registrarActividad: mock.activity }));

function fixture() {
  vi.resetAllMocks();
  const query = {
    eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null }),
  };
  mock.from.mockReturnValue(query);
  mock.rpc.mockResolvedValue({ error: null });
  return query;
}

describe("los folios de bitácora no autorizan operaciones de CxP", () => {
  it("excluye documentos de la papelera antes de leer el folio y respeta el rechazo del servidor", async () => {
    const query = fixture();
    mock.rpc.mockResolvedValue({ error: new Error("Baja") });
    await expect(capturarFacturaEntrante("doc","f")).rejects.toThrow("Baja");
    expect(query.is).toHaveBeenCalledWith("deleted_at",null);
    expect(mock.activity).not.toHaveBeenCalled();
  });

  it("no consulta ni registra un folio cuando se rechaza la programación", async () => {
    fixture();
    mock.rpc.mockResolvedValue({ error: new Error("No vigente") });
    await expect(programarPagoProveedor("f", null)).rejects.toThrow("No vigente");
    expect(mock.from).not.toHaveBeenCalled();
    expect(mock.activity).not.toHaveBeenCalled();
  });

  it("conserva el folio del cambio autorizado aunque la factura cambie de vigencia después", async () => {
    const query = fixture();
    query.maybeSingle.mockResolvedValue({ data: { folio_interno: "F1" } });
    await programarPagoProveedor("f", "2026-12-16");
    expect(mock.rpc).toHaveBeenCalledBefore(mock.from);
    expect(query.select).toHaveBeenCalledWith("folio_interno");
    expect(query.eq).toHaveBeenCalledWith("id","f");
    expect(mock.activity).toHaveBeenCalledWith(expect.objectContaining({ entidadNombre: "F1" }));
  });
});
