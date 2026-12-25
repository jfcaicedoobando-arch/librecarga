import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PortalPageShell } from "../PortalPageShell";

describe("PortalPageShell re-export", () => {
  it("renderiza título, descripción, acciones y contenido", () => {
    render(
      <PortalPageShell
        title="Mi portal"
        description="Resumen de operaciones"
        actions={<button type="button">Actualizar</button>}
      >
        <p>Contenido principal</p>
      </PortalPageShell>,
    );

    expect(screen.getByRole("heading", { name: "Mi portal" })).toBeInTheDocument();
    expect(screen.getByText("Resumen de operaciones")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actualizar" })).toBeInTheDocument();
    expect(screen.getByText("Contenido principal")).toBeInTheDocument();
  });
});
