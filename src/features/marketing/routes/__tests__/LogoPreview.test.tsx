import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import LogoPreview from "../LogoPreview";

describe("LogoPreview", () => {
  it("LogoPreview usa tokens semánticos text-body, text-section y text-display en los tres tamaños", () => {
    render(
      <MemoryRouter>
        <LogoPreview />
      </MemoryRouter>,
    );
    const marcas = screen.getAllByText("Libre Carga");
    expect(marcas.some((el) => el.classList.contains("text-body"))).toBe(true);
    expect(marcas.some((el) => el.classList.contains("text-section"))).toBe(true);
    expect(marcas.some((el) => el.classList.contains("text-display"))).toBe(true);
  });
});
