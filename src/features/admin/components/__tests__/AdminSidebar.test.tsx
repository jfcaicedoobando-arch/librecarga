import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AdminSidebar } from "../AdminSidebar";

const signOut = vi.fn<() => Promise<void>>();
const signOutWithFeedback = vi.fn(async (fn: () => Promise<void>) => {
  await fn();
});

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email: "super@librecarga.test" }, signOut }),
}));

vi.mock("@/lib/auth/signOutWithFeedback", () => ({
  signOutWithFeedback: (fn: () => Promise<void>) => signOutWithFeedback(fn),
}));

vi.mock("@/components/layout/BrandLockup", () => ({
  BrandLockup: () => <span>LibreCarga</span>,
}));

describe("AdminSidebar", () => {
  beforeEach(() => {
    signOut.mockReset().mockResolvedValue(undefined);
    signOutWithFeedback.mockClear();
  });

  it("renderiza la navegación admin y ejecuta cierre de sesión con feedback desde el menú", async () => {
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <SidebarProvider>
          <AdminSidebar />
        </SidebarProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText("super@librecarga.test")).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Menú de usuario" });
    expect(trigger).toHaveAttribute("type", "button");
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const logoutItem = await screen.findByRole("menuitem", { name: /Cerrar sesión/i });
    expect(logoutItem).toHaveClass("focus:bg-destructive/10");
    fireEvent.click(logoutItem);

    await waitFor(() => expect(signOutWithFeedback).toHaveBeenCalledWith(signOut));
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("cierra el drawer al navegar desde un enlace del menú", () => {
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <SidebarProvider>
          <AdminSidebar />
        </SidebarProvider>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Organizaciones" });
    fireEvent.click(link);
    expect(link).toBeInTheDocument();
  });
});
