import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, footer, children }: { open: boolean; footer: ReactNode; children: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import { NuevaTarifaDemoraDialog } from "../NuevaTarifaDemoraDialog";

describe("NuevaTarifaDemoraDialog fallback de cierre", () => {
  it("NuevaTarifaDemoraDialog invoca onOpenChange(false) desde el botón Cancelar fuera de FormDialogShell", () => {
    const onOpenChange = vi.fn();
    render(
      <NuevaTarifaDemoraDialog
        open
        onOpenChange={onOpenChange}
        form={{
          tipo_contenedor_id: "",
          desde_dia: 1,
          hasta_dia: null,
          monto_por_dia_usd: 0,
          vigente_desde: "2026-01-01",
          vigente_hasta: null,
          notas: null,
        }}
        setForm={vi.fn()}
        tipos={[]}
        isPending={false}
        canSubmit={false}
        tipoInvalido={false}
        vigenciaInvalida={null}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});
