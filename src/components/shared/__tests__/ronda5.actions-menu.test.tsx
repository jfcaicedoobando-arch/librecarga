import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { actionsColumn } from "../dataTable/actionsColumn";

describe("Round 5 · actionsColumn menú destructivo", () => {
  it("incluye focus:bg-destructive/10 en DropdownMenuItem destructivo", async () => {
    const col = actionsColumn<{ id: string }>({
      items: () => [{ label: "Eliminar", variant: "destructive", onSelect: vi.fn() }],
    });
    const cell = col.cell as (ctx: { row: { original: { id: string } } }) => React.ReactNode;
    render(<>{cell({ row: { original: { id: "1" } } })}</>);
    const trigger = screen.getByRole("button", { name: "Acciones" });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const item = await screen.findByRole("menuitem", { name: "Eliminar" });
    expect(item).toHaveClass("text-destructive", "focus:bg-destructive/10", "focus:text-destructive");
  });
});
