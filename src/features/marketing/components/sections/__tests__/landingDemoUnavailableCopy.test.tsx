// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { DEMO_ACCESS_AVAILABILITY } from "@/features/marketing/lib/demoAccessAvailability";
import { FOOTER } from "@/features/marketing/routes/landingCopy";
import { LandingCtaFinal } from "../LandingCtaFinal";
import { LandingDemo } from "../LandingDemo";
import { LandingHero } from "../LandingHero";
import { LandingFooter } from "../LandingFooter";
import { LandingNav } from "../LandingNav";
import { LandingPrecio } from "../LandingPrecio";
import { MobileStickyCta } from "../MobileStickyCta";
import { DEMO_GUIADA_MAILTO, MarketingPrimaryCta } from "../../MarketingPrimaryCta";
import GuiaPuertosMexico from "@/features/marketing/routes/GuiaPuertosMexico";
import GuiaCartaPorte from "@/features/marketing/routes/GuiaCartaPorte";
import GuiaIncoterms2020 from "@/features/marketing/routes/GuiaIncoterms2020";
import Landing from "@/features/marketing/routes/Landing";

// DOM/state regression only; this does not assert browser layout or mobile GUI coverage.
describe("landing con demo no disponible", () => {
  it("muestra directamente el placeholder de demo guiada sin pedir video inexistente", () => {
    const { container } = render(<LandingDemo />);

    expect(screen.getByText("Conoce Libre Carga")).toBeInTheDocument();
    expect(screen.queryByText("Demo en producción")).not.toBeInTheDocument();
    expect(screen.getByText(
      "Estamos grabando el recorrido oficial. Mientras tanto, podemos darte una demo guiada en vivo.",
    )).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("form, input, textarea, select")).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Agendar demo guiada" })).toHaveAttribute(
      "href",
      `mailto:${FOOTER.contact}?subject=${encodeURIComponent("Quiero una demo guiada de Libre Carga")}`,
    );
  });

  it.each([
    ["navegación", LandingNav],
    ["hero", LandingHero],
    ["CTA final", LandingCtaFinal],
  ] as const)("mantiene el acceso deshabilitado en %s", (_name, Section) => {
    const { container } = render(<MemoryRouter><Section /></MemoryRouter>);
    const button = screen.getByRole("button", { name: DEMO_ACCESS_AVAILABILITY.label });

    expect(button.tagName).toBe("BUTTON");
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(DEMO_ACCESS_AVAILABILITY.message);
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Enter" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(container.querySelector("form, input, textarea, select")).toBeNull();
  });

  it("enlaces públicos usan /#..., portal apunta a /portal/login y ocultan registro sin aprobación legal", () => {
    render(
      <MemoryRouter>
        <LandingNav />
        <LandingFooter />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: "Demo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Crear cuenta gratis/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Portal del cliente" })).toHaveAttribute("href", "/portal/login");
    expect(screen.getByRole("link", { name: "Recorrido" })).toHaveAttribute("href", "/#recorrido");
    expect(screen.getAllByRole("link", { name: "Módulos" })[0]).toHaveAttribute("href", "/#modulos");
    expect(screen.getAllByRole("link", { name: "Cómo funciona" })[0]).toHaveAttribute("href", "/#como-funciona");
    expect(screen.getAllByRole("link", { name: "Precio" })[0]).toHaveAttribute("href", "/#precio");
    expect(screen.getByRole("link", { name: "Recursos" })).toHaveAttribute("href", "/#recursos");
    expect(screen.getByRole("link", { name: "Preguntas" })).toHaveAttribute("href", "/#faq");
    expect(screen.getByRole("link", { name: "Preguntas frecuentes" })).toHaveAttribute("href", "/#faq");
  });

  it("MarketingPrimaryCta muestra demo guiada sin aprobación legal y signup cuando está aprobado", () => {
    const { rerender } = render(<MemoryRouter><MarketingPrimaryCta approved={false} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Agendar demo guiada" })).toHaveAttribute("href", DEMO_GUIADA_MAILTO);
    rerender(<MemoryRouter><MarketingPrimaryCta approved signupLabel="Crear cuenta gratis" /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Crear cuenta gratis" })).toHaveAttribute("href", "/login?tab=signup");
  });

  it.each([
    ["LandingHero", LandingHero],
    ["LandingPrecio", LandingPrecio],
    ["LandingCtaFinal", LandingCtaFinal],
    ["GuiaPuertosMexico", GuiaPuertosMexico],
    ["GuiaCartaPorte", GuiaCartaPorte],
    ["GuiaIncoterms2020", GuiaIncoterms2020],
  ] as const)("sustituye CTA de registro por demo guiada en %s", (_name, Comp) => {
    render(<MemoryRouter><Comp /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: /Crear cuenta gratis/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Agendar demo guiada" })[0]).toHaveAttribute("href", DEMO_GUIADA_MAILTO);
  });

  it.each([
    ["GuiaCartaPorte", GuiaCartaPorte],
    ["GuiaIncoterms2020", GuiaIncoterms2020],
    ["GuiaPuertosMexico", GuiaPuertosMexico],
  ] as const)("incluye skip-link hacia #main en %s", (_name, Guia) => {
    render(<MemoryRouter><Guia /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Saltar al contenido principal" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
  });

  it("MobileStickyCta usa demo guiada tras hacer scroll y LandingFooter deja espacio inferior", () => {
    Object.defineProperty(window, "scrollY", { value: 600, configurable: true });
    render(<MemoryRouter><MobileStickyCta /><LandingFooter /></MemoryRouter>);
    fireEvent.scroll(window);
    expect(screen.getByRole("link", { name: "Agendar demo guiada" })).toHaveAttribute("href", DEMO_GUIADA_MAILTO);
    const footerContainer = screen.getByRole("contentinfo").firstElementChild;
    expect(footerContainer).toHaveClass("pb-28", "md:py-14");
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("LandingNav alterna aria-label del menú móvil y Landing incluye skip-link hacia #main", () => {
    render(<MemoryRouter><Landing /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Saltar al contenido principal" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    const toggle = screen.getByRole("button", { name: "Abrir menú" });
    expect(toggle.className).toContain("min-h-11 min-w-11");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Cerrar menú" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Navieras que rastreamos").className).toContain("text-primary-foreground/75");
  });
});
