/**
 * Regresión de accesibilidad: el badge de alertas del sidebar debe anunciar
 * "1 alerta" / "2 alertas", no "2 alertas" para el singular.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { Home } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider } from "@/components/ui/sidebar";
import { SidebarMenuItemBlock } from "@/components/layout/SidebarMenuItemBlock";
import type { SidebarItem } from "@/components/layout/sidebarActivo";

const ITEM = (badgeCount: number): SidebarItem => ({
  title: "Inicio",
  url: "/",
  icon: Home,
  badgeCount,
});

const renderItem = (badgeCount: number, collapsed = false) =>
  render(
    <MemoryRouter initialEntries={["/"]}>
      <SidebarProvider>
        <TooltipProvider>
          <SidebarMenuItemBlock
            item={ITEM(badgeCount)}
            items={[ITEM(badgeCount)]}
            pathname="/"
            search=""
            collapsed={collapsed}
            onNavigate={vi.fn()}
          />
        </TooltipProvider>
      </SidebarProvider>
    </MemoryRouter>,
  );

describe("SidebarMenuItemBlock · accesibilidad", () => {
  it("anuncia '1 alerta' cuando hay una sola alerta", () => {
    renderItem(1);
    expect(screen.getByText("1 alerta activa")).toHaveClass("sr-only");
    expect(screen.getByRole("link", { name: /Inicio.*1 alerta activa/i })).toBeInTheDocument();
  });

  it("anuncia '2 alertas' cuando hay varias alertas", () => {
    renderItem(2);
    expect(screen.getByText("2 alertas activas")).toHaveClass("sr-only");
    expect(screen.getByRole("link", { name: /Inicio.*2 alertas activas/i })).toBeInTheDocument();
  });

  it("en modo colapsado el enlace anuncia el conteo y el dot es decorativo", () => {
    const { container } = renderItem(1, true);
    expect(screen.getByRole("link", { name: /Inicio \(1 alerta activa\)/i })).toBeInTheDocument();
    const dot = container.querySelector(".bg-destructive");
    expect(dot).toHaveAttribute("aria-hidden", "true");
  });

  it("marca aria-current='page' en el enlace de la ruta activa", () => {
    renderItem(0);
    expect(screen.getByRole("link", { name: "Inicio" })).toHaveAttribute("aria-current", "page");
  });
});
