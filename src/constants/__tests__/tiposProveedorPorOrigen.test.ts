import { describe, expect, it } from "vitest";
import {
  TIPOS_PROVEEDOR,
  TIPOS_PROVEEDOR_EXTRANJERO,
  tiposProveedorPorOrigen,
} from "@/constants/proveedorConstants";

describe("tiposProveedorPorOrigen", () => {
  it("ofrece Administrativo a los proveedores extranjeros", () => {
    expect(tiposProveedorPorOrigen("Extranjero")).toContain("Administrativo");
  });

  it("mantiene los tipos extranjeros ya disponibles", () => {
    const tipos = tiposProveedorPorOrigen("Extranjero");
    expect(tipos).toEqual(["Naviera", "Aerolínea", "Agente de Carga", "Administrativo"]);
  });

  it("no inventa tipos fuera del catálogo general", () => {
    for (const tipo of TIPOS_PROVEEDOR_EXTRANJERO) {
      expect(TIPOS_PROVEEDOR).toContain(tipo);
    }
  });

  it("muestra todos los tipos a los proveedores nacionales", () => {
    expect(tiposProveedorPorOrigen("Nacional")).toEqual(TIPOS_PROVEEDOR);
    expect(tiposProveedorPorOrigen(null)).toEqual(TIPOS_PROVEEDOR);
  });

  it("conserva un tipo legacy extranjero para no romper la edición", () => {
    const tipos = tiposProveedorPorOrigen("Extranjero", "Custodia");
    expect(tipos).toContain("Custodia");
    expect(tipos).toContain("Administrativo");
  });
});
