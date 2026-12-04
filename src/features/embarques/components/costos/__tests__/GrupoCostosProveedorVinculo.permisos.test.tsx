import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AppRole } from "@/types/appRole";

const mockRole = vi.hoisted(() => ({ current: "contador" as AppRole }));
vi.mock("@/hooks/shared", () => ({ usePermissions: () => ({ role: mockRole.current }) }));

import { GrupoCostosProveedorVinculo } from "../GrupoCostosProveedorVinculo";

describe("GrupoCostosProveedorVinculo · permisos de catálogo de proveedores", () => {
  it("omite enlace y copy de Compras › Proveedores para coordinador_logistico", () => {
    mockRole.current = "coordinador_logistico";
    render(<GrupoCostosProveedorVinculo proveedorNombre="Naviera X" onVincular={vi.fn()} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText(/Compras › Proveedores/)).not.toBeInTheDocument();
    expect(screen.getByText(/solicita su alta a Compras/i)).toBeInTheDocument();
  });

  it("mantiene el enlace a Compras › Proveedores para contador", () => {
    mockRole.current = "contador";
    render(<GrupoCostosProveedorVinculo proveedorNombre="Naviera X" onVincular={vi.fn()} />);
    expect(screen.getByRole("link", { name: /Compras › Proveedores/ })).toHaveAttribute(
      "href",
      "/compras/proveedores",
    );
  });
});
