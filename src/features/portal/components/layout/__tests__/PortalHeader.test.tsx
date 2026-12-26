import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { PortalHeader } from "../PortalHeader";

vi.mock("@/components/layout/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/feedback/FeedbackButton", () => ({
  FeedbackButton: () => <button type="button">Feedback</button>,
}));
vi.mock("../PortalNotificationsBell", () => ({ PortalNotificationsBell: () => null }));
vi.mock("@/components/layout/portal/PortalUserMenu", () => ({
  PortalUserMenu: () => null,
}));
vi.mock("@/components/layout/BrandLockup", () => ({
  BrandLockup: ({ subtitle }: { subtitle?: string }) => <span>{subtitle ?? "LC"}</span>,
}));

describe("PortalHeader", () => {
  it("PortalHeader oculta FeedbackButton en móvil (< sm) con hidden sm:contents", () => {
    render(
      <MemoryRouter>
        <PortalHeader
          pathname="/portal"
          orgName="Agencia Demo"
          activeSection="Inicio"
          initials="LC"
          onSignOut={vi.fn()}
        />
      </MemoryRouter>,
    );
    const feedback = screen.getByRole("button", { name: "Feedback" });
    expect(feedback.parentElement).toHaveClass("hidden", "sm:contents");
    expect(screen.getByRole("navigation", { name: "Navegación principal" })).toBeInTheDocument();
  });
});
