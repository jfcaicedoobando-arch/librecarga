import { describe, it, expect, vi, beforeEach } from "vitest";

const insert = vi.fn();
const orders: Array<[string, unknown]> = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => {
      const readChain = {
        select: () => readChain,
        is: () => readChain,
        order: (col: string, opts?: unknown) => { orders.push([col, opts]); return readChain; },
        range: async () => ({ data: [], error: null, count: 0 }),
      };
      return {
        ...readChain,
        insert: (fila: unknown) => {
          insert(fila);
          return { select: () => ({ single: async () => ({ data: { id: "1", nombre: "X" }, error: null }) }) };
        },
      };
    }),
  },
}));

import { crearContacto, crearEmpresa, fetchContactos, fetchEmpresas } from "../objetosCrm";

describe("objetosCrm — validaciones de alta y paginación", () => {
  beforeEach(() => {
    insert.mockClear();
    orders.length = 0;
  });

  it("rechaza empresa sin nombre sin tocar la base", async () => {
    await expect(crearEmpresa("   ")).rejects.toThrow("obligatorio");
    expect(insert).not.toHaveBeenCalled();
  });

  it("rechaza contacto con correo inválido", async () => {
    await expect(crearContacto({ nombre: "Ana", email: "ana@" })).rejects.toThrow("correo");
    expect(insert).not.toHaveBeenCalled();
  });

  it("normaliza correo y vacíos a null", async () => {
    await crearContacto({ nombre: " Ana ", email: " ANA@X.MX ", telefono: " " });
    expect(insert).toHaveBeenCalledWith({ nombre: "Ana", email: "ana@x.mx", telefono: null });
  });

  it("agrega desempate por id ascendente al paginar empresas y contactos", async () => {
    await fetchEmpresas("", 0);
    expect(orders).toEqual([["nombre", undefined], ["id", { ascending: true }]]);
    orders.length = 0;
    await fetchContactos("", 0);
    expect(orders).toEqual([["nombre", undefined], ["id", { ascending: true }]]);
  });
});
