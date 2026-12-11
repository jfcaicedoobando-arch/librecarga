import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NavieraFormDialog } from "../NavieraFormDialog";
import type { Naviera } from "../../services/catalogosTypes";

const mocks = vi.hoisted(() => ({
  agregar: vi.fn(),
  editar: vi.fn(),
}));

vi.mock("../../hooks/useNavieras", () => ({
  useAdminNavieras: () => ({
    agregarNaviera: { mutate: mocks.agregar, isPending: false },
    editarNaviera: { mutate: mocks.editar, isPending: false },
  }),
}));

beforeEach(() => {
  mocks.agregar.mockReset();
  mocks.editar.mockReset();
});

describe("NavieraFormDialog · URL de tracking", () => {
  it("permite capturar y guardar la URL de tracking al editar una naviera", () => {
    const naviera: Naviera = {
      id: "nav-ts",
      code: "TSLY",
      name: "TS Lines",
      activo: true,
      created_at: "2026-01-01",
      tracking_url_template: null,
    };
    render(<NavieraFormDialog open onOpenChange={vi.fn()} naviera={naviera} />);

    fireEvent.change(screen.getByLabelText("URL de tracking (opcional)"), {
      target: { value: "http://tslines.container-tracking.org/" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(mocks.editar).toHaveBeenCalledWith(
      {
        id: "nav-ts",
        code: "TSLY",
        name: "TS Lines",
        tracking_url_template: "http://tslines.container-tracking.org/",
      },
      expect.any(Object),
    );
  });

  it("bloquea guardar una URL sin esquema http/https", () => {
    render(<NavieraFormDialog open onOpenChange={vi.fn()} nombreInicial="TS Lines" />);

    fireEvent.change(screen.getByLabelText("Código SCAC / corto"), { target: { value: "TSLY" } });
    fireEvent.change(screen.getByLabelText("URL de tracking (opcional)"), {
      target: { value: "javascript:alert(1)" },
    });

    expect(screen.getByRole("button", { name: "Crear naviera" })).toBeDisabled();
    expect(screen.getByText(/Usa una URL válida que comience con http:\/\/ o https:\/\//)).toBeVisible();
  });
});
