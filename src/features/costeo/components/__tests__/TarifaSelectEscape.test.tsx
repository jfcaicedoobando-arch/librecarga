import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { agruparTiposParaSelector, type TipoContenedorCanonico } from "@/features/catalogos";

const MOCK_TIPOS: TipoContenedorCanonico[] = [
  {
    id: "id-dry-20",
    code: "20DV",
    name: "20' Dry (Standard)",
    created_at: "2026-01-01T00:00:00Z",
    activo: true,
    idsEquivalentes: ["id-dry-20"],
  },
  {
    id: "id-gp-20",
    code: "20GP",
    name: "20' GP",
    created_at: "2026-02-01T00:00:00Z",
    activo: true,
    idsEquivalentes: ["id-gp-20"],
  },
  {
    id: "id-hc-40",
    code: "40HC",
    name: "40' High Cube",
    created_at: "2026-01-01T00:00:00Z",
    activo: true,
    idsEquivalentes: ["id-hc-40"],
  },
];

describe("Radix Select + Dialog Esc + 20' GP deduplication", () => {
  it("colapsa 20' Dry (Standard) y 20' GP en una opción y preserva ID guardado", () => {
    const sinSeleccion = agruparTiposParaSelector(MOCK_TIPOS);
    expect(sinSeleccion).toHaveLength(2);
    expect(sinSeleccion.map((t) => t.id)).toEqual(["id-dry-20", "id-hc-40"]);

    const conGpGuardado = agruparTiposParaSelector(MOCK_TIPOS, "id-gp-20");
    expect(conGpGuardado).toHaveLength(2);
    expect(conGpGuardado.map((t) => t.id)).toContain("id-gp-20");
  });

  it.each([true, false])("Esc con Select abierto no cierra el Dialog padre (controlado: %s)", async (controlled) => {
    const onOpenChange = vi.fn();
    const onSelectChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Nueva tarifa</DialogTitle>
          <Select {...(controlled ? { open: true } : { defaultOpen: true })} onOpenChange={onSelectChange}>
            <SelectTrigger aria-label="Naviera">
              <SelectValue placeholder="Selecciona naviera" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cosco">COSCO</SelectItem>
              <SelectItem value="kmtc">KMTC</SelectItem>
            </SelectContent>
          </Select>
        </DialogContent>
      </Dialog>,
    );

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "COSCO" })).toBeVisible();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onSelectChange).toHaveBeenCalledWith(false);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    if (!controlled) {
      await waitFor(() => expect(screen.getByRole("combobox", { name: "Naviera" })).toHaveFocus());
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: "Nueva tarifa" })).toBeVisible();
      fireEvent.keyDown(screen.getByRole("combobox", { name: "Naviera" }), { key: "Escape" });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    }
  });
});
