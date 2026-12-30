import { describe, it, expect, vi, beforeEach } from "vitest";

const { insertMock, existentesMock, eqMock } = vi.hoisted(() => ({
  insertMock: vi.fn(),
  existentesMock: vi.fn(),
  eqMock: vi.fn(),
}));

// M4 (auditoría 3-3): el alta va por la RPC canónica `crear_clientes`.
// Defecto 4: antes del alta se consultan las claves ya existentes (`from`).

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (_fn: string, args: { p_clientes: unknown[] }) => insertMock(args.p_clientes),
    from: () => {
      const chain = {
        select: () => chain,
        is: () => chain,
        eq: (col: string, val: string) => { eqMock(col, val); return chain; },
        in: () => existentesMock(),
      };
      return chain;
    },
  },
}));
vi.mock("@/lib/text/razonSocial", () => ({
  normalizarRazonSocial: (s: string) => s.trim().toUpperCase(),
}));

import { createClientesLote } from "../importLote";
import { IMPORT_LOTE_TAMANO } from "@/lib/csv/importLimits";

function filas(n: number) {
  return Array.from({ length: n }, (_, i) => ({ nombre: ` cliente ${i} ` })) as never[];
}

beforeEach(() => {
  insertMock.mockReset();
  existentesMock.mockReset();
  eqMock.mockReset();
  existentesMock.mockImplementation(async () => ({ data: [], error: null }));
  insertMock.mockImplementation(async (lote: { nombre: string }[]) => ({
    data: lote.map((c, i) => ({ id: `c${i}`, ...c })),
    error: null,
  }));
});

describe("createClientesLote", () => {
  it.each(["XEXX010101000", "XAXX010101000"])("COM-12 deduplica por nombre cuando el RFC es %s", async rfc => {
    existentesMock.mockResolvedValueOnce({ data: [{ nombre: "ANTERIOR", rfc }], error: null });
    const result = await createClientesLote(["Anterior", "A", "B", "A"].map(nombre => ({ nombre, rfc })));
    expect(result.creados.map(c => c.nombre)).toEqual(["A", "B"]);
    expect(result.omitidos).toBe(2);
  });
  it("agrupa en lotes de IMPORT_LOTE_TAMANO con un solo insert por lote", async () => {
    const { creados } = await createClientesLote(filas(IMPORT_LOTE_TAMANO + 5));
    expect(insertMock).toHaveBeenCalledTimes(2);
    expect((insertMock.mock.calls[0] as unknown as [unknown[]])[0]).toHaveLength(
      IMPORT_LOTE_TAMANO,
    );
    expect((insertMock.mock.calls[1] as unknown as [unknown[]])[0]).toHaveLength(5);
    expect(creados).toHaveLength(IMPORT_LOTE_TAMANO + 5);
  });

  it("normaliza la razón social de cada fila", async () => {
    await createClientesLote(filas(1));
    const lote = (insertMock.mock.calls[0] as unknown as [{ nombre: string }[]])[0];
    expect(lote[0].nombre).toBe("CLIENTE 0");
  });

  it("reporta cuántos clientes se alcanzaron a guardar cuando un lote falla", async () => {
    insertMock.mockImplementationOnce(async (lote: unknown[]) => ({
      data: lote.map(() => ({ id: "x" })),
      error: null,
    }));
    insertMock.mockImplementationOnce(async () => ({
      data: null,
      error: { message: "RFC duplicado" },
    }));
    await expect(createClientesLote(filas(IMPORT_LOTE_TAMANO + 3))).rejects.toThrow(
      `Se importaron ${IMPORT_LOTE_TAMANO} de ${IMPORT_LOTE_TAMANO + 3} clientes`,
    );
  });

  it("no llama a la base cuando no hay filas", async () => {
    expect(await createClientesLote([])).toEqual({ creados: [], omitidos: 0 });
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("omite las filas cuyo cliente ya existe (defecto 4)", async () => {
    existentesMock.mockImplementation(async () => ({
      data: [{ nombre: "CLIENTE 0", rfc: null }],
      error: null,
    }));
    const { creados, omitidos } = await createClientesLote(filas(3));
    expect(omitidos).toBe(1);
    expect(creados).toHaveLength(2);
  });

  it("omite duplicados repetidos dentro del mismo archivo", async () => {
    const dup = [{ nombre: "ACME" }, { nombre: " acme " }] as never[];
    const { creados, omitidos } = await createClientesLote(dup);
    expect(omitidos).toBe(1);
    expect(creados).toHaveLength(1);
  });

  it("no crea clientes de la primera organización si la segunda no se pudo consultar", async () => {
    existentesMock.mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "Error de lectura" } });
    const progreso = vi.fn();
    await expect(createClientesLote([
      { nombre: "ACME", organization_id: "org-a" },
      { nombre: "ACME", organization_id: "org-b" },
    ], progreso)).rejects.toThrow("Error de lectura");
    expect(insertMock).not.toHaveBeenCalled();
    expect(progreso).not.toHaveBeenCalled();
  });

  it("filtra clavesExistentes por organization_id agrupando lotes multi-org", async () => {
    const rows = [
      { nombre: "ACME", organization_id: "org-a" },
      { nombre: "ACME", organization_id: "org-b" },
    ] as never[];
    const { creados, omitidos } = await createClientesLote(rows);
    expect(eqMock).toHaveBeenCalledWith("organization_id", "org-a");
    expect(eqMock).toHaveBeenCalledWith("organization_id", "org-b");
    expect(omitidos).toBe(0);
    expect(creados).toHaveLength(2);
  });
});
