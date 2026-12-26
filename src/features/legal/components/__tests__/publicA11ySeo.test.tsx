// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AuthCard } from "@/features/auth/components/AuthCard";
import NotFound from "@/features/auth/routes/NotFound";
import { AyudaPublicShell } from "@/features/dashboard/components/AyudaPublicShell";
import Terminos from "@/features/legal/routes/Terminos";
import Privacidad from "@/features/legal/routes/Privacidad";
import Seguridad from "@/features/legal/routes/Seguridad";

vi.mock("@/features/dashboard/routes/Ayuda", () => ({
  default: () => <div>Contenido ayuda</div>,
}));

describe("Superficies públicas — landmarks, h1 visible, SEO y copy legal", () => {
  it("AuthCard expone landmark main y h1 visible", () => {
    render(<AuthCard title="Iniciar sesión en Libre Carga"><span>form</span></AuthCard>);
    expect(screen.getByRole("main")).toBeInTheDocument();
    const h1 = screen.getByRole("heading", { level: 1, name: "Iniciar sesión en Libre Carga" });
    expect(h1).toBeVisible();
    expect(h1).not.toHaveClass("sr-only");
    expect(h1.className).toContain("text-display");
  });

  it("NotFound usa landmark main y h1", () => {
    render(<MemoryRouter><NotFound /></MemoryRouter>);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Página no encontrada" })).toBeVisible();
  });

  it("AyudaPublicShell envuelve contenido en main y define title específico", async () => {
    render(<MemoryRouter><AyudaPublicShell /></MemoryRouter>);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(document.title).toBe("Centro de ayuda · Libre Carga");
    expect(await screen.findByText("Contenido ayuda")).toBeInTheDocument();
  });

  it("Terminos en revisión muestra copy neutro sin mencionar datos personales", () => {
    render(<MemoryRouter><Terminos /></MemoryRouter>);
    expect(screen.getByText(/términos y condiciones/i, { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByText(/datos personales/i)).not.toBeInTheDocument();
  });

  it("Privacidad en revisión oculta fecha de actualización", () => {
    render(<MemoryRouter><Privacidad /></MemoryRouter>);
    expect(screen.queryByText(/Actualizado/i)).not.toBeInTheDocument();
  });

  it("Seguridad usa tipografía semántica en aviso, tarjeta y CTA", () => {
    const { container } = render(<MemoryRouter><Seguridad /></MemoryRouter>);
    const cta = screen.getByRole("link", { name: /Contactar al equipo/i });
    expect(cta.className).toContain("text-body");
    expect(cta.className).toContain("min-h-11 md:min-h-0");
    expect(container.querySelector(".prose-sm")).toBeNull();
    expect(container.querySelectorAll("h3")).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 2, name: "Acceso y autenticación" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "Datos que recabamos" }).className).toContain("text-section");
    expect(screen.getByRole("heading", { level: 2, name: "Datos que recabamos" }).parentElement?.className).toContain("text-body");
    expect(screen.getByRole("link", { name: "Saltar al contenido principal" })).toHaveAttribute("href", "#legal-main");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByText(/contenido editable mantenido por Libre Carga/i).className).toContain("text-label");
  });
});
