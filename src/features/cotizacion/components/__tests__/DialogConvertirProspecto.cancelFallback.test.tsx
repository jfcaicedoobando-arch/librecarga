import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EMPTY_CLIENTE_FORM } from "@/features/cliente/types/clienteForm";

vi.mock("@/features/cliente", () => ({
  ClienteFiscalSelects: () => null,
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import DialogConvertirProspecto from "../DialogConvertirProspecto";

describe("DialogConvertirProspecto fallback de cierre", () => {
  it("DialogConvertirProspecto invoca onOpenChange(false) desde el botón Cancelar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <DialogConvertirProspecto
        open
        onOpenChange={onOpenChange}
        clienteForm={EMPTY_CLIENTE_FORM}
        setClienteForm={vi.fn()}
        onConvertir={vi.fn()}
        isPending={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
