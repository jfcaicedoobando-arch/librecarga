import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";

describe("Hint · accesibilidad por teclado (ui)", () => {
  it("Hint ui agrega tabIndex=0 y ring preservando className en span, div, p, svg y Badge", () => {
    const { container } = render(
      <>
        <Hint label="Ayuda span"><span className="custom-span">Texto</span></Hint>
        <Hint label="Ayuda div"><div className="custom-div">Bloque</div></Hint>
        <Hint label="Ayuda p"><p className="custom-p">Párrafo</p></Hint>
        <Hint label="Ayuda svg"><svg data-testid="icono-hint" className="custom-svg" /></Hint>
        <Hint label="Ayuda badge"><Badge className="custom-badge">Estado</Badge></Hint>
      </>,
    );
    const span = screen.getByText("Texto");
    const div = screen.getByText("Bloque");
    const p = screen.getByText("Párrafo");
    const svg = screen.getByTestId("icono-hint");
    const badge = screen.getByText("Estado");

    for (const [el, custom] of [
      [span, "custom-span"],
      [div, "custom-div"],
      [p, "custom-p"],
      [svg, "custom-svg"],
      [badge, "custom-badge"],
    ] as const) {
      expect(el).toHaveAttribute("tabindex", "0");
      const cls = el.getAttribute("class") ?? "";
      expect(cls).toContain(custom);
      expect(cls).toContain("focus-visible:ring-2");
    }
    expect(container.querySelectorAll("[tabindex='0']").length).toBe(5);
  });

  it("Hint ui respeta elementos nativamente enfocables, tabIndex explícito y disabled", () => {
    render(
      <>
        <Hint label="Botón"><button type="button">Acción</button></Hint>
        <Hint label="Negativo"><span tabIndex={-1}>No tab</span></Hint>
        <Hint><span>Plano</span></Hint>
      </>,
    );
    expect(screen.getByRole("button", { name: "Acción" })).not.toHaveAttribute("tabindex");
    expect(screen.getByText("No tab")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByText("Plano")).not.toHaveAttribute("tabindex");
  });

  it("Hint ui no duplica tabIndex en span que envuelve un Button habilitado", () => {
    render(
      <>
        <Hint label="Exportar">
          <span className="inline-flex">
            <Button>Habilitado</Button>
          </span>
        </Hint>
        <Hint label="Sin datos">
          <span className="inline-flex">
            <Button disabled>Deshabilitado</Button>
          </span>
        </Hint>
      </>,
    );
    expect(screen.getByRole("button", { name: "Habilitado" }).parentElement).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("button", { name: "Deshabilitado" }).parentElement).toHaveAttribute("tabindex", "0");
  });
});
