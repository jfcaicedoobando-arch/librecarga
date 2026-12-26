import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "../AppSidebar";

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email: "ana@librecarga.com" }, effectiveRole: "admin", signOut: vi.fn() }),
}));
vi.mock("@/lib/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: "light", toggleTheme: vi.fn() }),
}));
vi.mock("@/hooks/shared", () => ({
  useCopyText: () => vi.fn(),
  useIsMobile: () => false,
}));
vi.mock("@/hooks/layout", () => ({
  useAppSidebarSections: () => [],
  useSidebarCollapse: () => ({ isCollapsed: () => false, toggle: vi.fn() }),
  useDesbordamientoVertical: () => ({
    ref: { current: null },
    estado: { hayArriba: true, hayAbajo: false },
  }),
}));
vi.mock("@/components/layout/OrgSwitcher", () => ({ OrgSwitcher: () => null }));
vi.mock("@/components/layout/OrgBadge", () => ({ OrgBadge: () => null }));
vi.mock("@/components/layout/SidebarGroupBlock", () => ({ SidebarGroupBlock: () => null }));
vi.mock("@/components/layout/SidebarUserMenu", () => ({ SidebarUserMenu: () => null }));

describe("AppSidebar", () => {
  it("AppSidebar reenvía ref a Sidebar y coloca rail-scroll-arriba arriba en SidebarContent", () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <MemoryRouter>
        <SidebarProvider>
          <AppSidebar ref={ref} />
        </SidebarProvider>
      </MemoryRouter>,
    );
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    const fade = screen.getByTestId("rail-scroll-arriba");
    expect(fade).toHaveClass("sticky", "top-0");
    expect(fade.parentElement?.firstElementChild).toBe(fade);
  });
});
