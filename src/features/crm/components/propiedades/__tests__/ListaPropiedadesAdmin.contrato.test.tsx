import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ListaPropiedadesAdmin } from "../ListaPropiedadesAdmin";

const crear = vi.hoisted(() => vi.fn());
vi.mock("@/features/crm/hooks/usePropiedadesCrm", () => ({
  usePropiedadesCrm: () => ({ data: [] }),
  useCrearPropiedad: () => ({ mutate: crear, isPending: false }),
}));

it("crea la propiedad con la clave de catálogo y el objeto elegido", () => {
  render(<ListaPropiedadesAdmin objeto="empresa" />);
  expect(screen.getByRole("combobox", { name: "Tipo de propiedad" })).toHaveTextContent("Texto libre");
  const boton = screen.getByRole("button", { name: "Crear propiedad" });
  expect(boton).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Nombre de la nueva propiedad"), { target: { value: "Referencia" } });
  fireEvent.click(boton);
  expect(crear).toHaveBeenCalledWith(
    { objeto: "empresa", etiqueta: "Referencia", tipo: "texto", orden: 1 }, expect.any(Object),
  );
});
