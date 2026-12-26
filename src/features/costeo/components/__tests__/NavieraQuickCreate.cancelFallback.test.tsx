import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const navieraState = vi.hoisted(() => ({ isPending: false }));

vi.mock("@/features/catalogos/hooks", () => ({
  useAdminNavieras: () => ({
    agregarNaviera: { isPending: navieraState.isPending, mutate: vi.fn() },
  }),
}));
vi.mock("@/hooks/shared", () => ({
  usePermissions: () => ({ isSuperAdmin: true }),
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({
    open,
    onOpenChange,
    footer,
    children,
  }: {
    open: boolean;
    onOpenChange: (next: boolean) => void;
    footer: ReactNode;
    children: ReactNode;
  }) =>
    open ? (
      <div role="dialog">
        <button type="button" onClick={() => onOpenChange(false)}>Cerrar shell</button>
        {children}
        {footer}
      </div>
    ) : null,
}));

import { NavieraQuickCreate } from "../NavieraQuickCreate";

beforeEach(() => {
  navieraState.isPending = false;
});

describe("NavieraQuickCreate cierre y fallback", () => {
  it("cierra desde el botón Cancelar fuera de FormDialogShell y desde onOpenChange del shell", () => {
    render(<NavieraQuickCreate onCreada={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Agregar naviera/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Agregar naviera/i }));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar shell" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ignora onOpenChange del shell mientras la creación está pendiente", () => {
    navieraState.isPending = true;
    render(<NavieraQuickCreate onCreada={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Agregar naviera/i }));

    fireEvent.click(screen.getByRole("button", { name: "Cerrar shell" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
