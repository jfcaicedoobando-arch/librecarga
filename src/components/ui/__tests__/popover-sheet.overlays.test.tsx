import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

describe("PopoverContent · propagación de rueda", () => {
  it("detiene propagación del evento wheel e invoca onWheel", () => {
    const parentWheel = vi.fn();
    const onWheel = vi.fn();
    render(
      <div onWheel={parentWheel}>
        <Popover open>
          <PopoverTrigger asChild>
            <button type="button">Abrir</button>
          </PopoverTrigger>
          <PopoverContent onWheel={onWheel}>
            <div>Contenido con scroll</div>
          </PopoverContent>
        </Popover>
      </div>,
    );

    const content = screen.getByText("Contenido con scroll");
    fireEvent.wheel(content, { deltaY: 100 });
    expect(onWheel).toHaveBeenCalledOnce();
    expect(parentWheel).not.toHaveBeenCalled();
  });
});

describe("SheetContent · guardas Sonner y listbox abierto", () => {
  it("evita cierre al interactuar con Sonner toaster (pointerDown y focus/interact)", async () => {
    const onOpenChange = vi.fn();
    const onPointerDownOutside = vi.fn();
    const onInteractOutside = vi.fn();
    const toaster = document.createElement("div");
    toaster.setAttribute("data-sonner-toaster", "");
    const toastBtn = document.createElement("button");
    toastBtn.textContent = "Deshacer";
    toaster.appendChild(toastBtn);
    document.body.appendChild(toaster);

    try {
      render(
        <Sheet open onOpenChange={onOpenChange}>
          <SheetContent
            onPointerDownOutside={onPointerDownOutside}
            onInteractOutside={onInteractOutside}
          >
            <SheetTitle>Panel</SheetTitle>
            <SheetDescription>Detalles</SheetDescription>
          </SheetContent>
        </Sheet>,
      );

      // Radix DismissableLayer registra el listener de pointerdown en el siguiente tick.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      fireEvent.pointerDown(toastBtn, { pointerType: "mouse", button: 0 });
      fireEvent.click(toastBtn);
      await waitFor(() => expect(onPointerDownOutside).toHaveBeenCalledOnce());
      expect(onPointerDownOutside.mock.calls[0][0].defaultPrevented).toBe(true);
      expect(onInteractOutside).toHaveBeenCalledOnce();
      expect(onInteractOutside.mock.calls[0][0].defaultPrevented).toBe(true);

      fireEvent.focusIn(toastBtn);
      await waitFor(() => expect(onInteractOutside.mock.calls.length).toBeGreaterThanOrEqual(1));
      expect(onOpenChange).not.toHaveBeenCalled();
    } finally {
      toaster.remove();
    }
  });

  it("bloquea Escape cuando hay un listbox abierto encima del Sheet", () => {
    const onEscapeKeyDown = vi.fn();
    const onOpenChange = vi.fn();
    const listbox = document.createElement("div");
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("data-state", "open");
    document.body.appendChild(listbox);

    try {
      render(
        <Sheet open onOpenChange={onOpenChange}>
          <SheetContent onEscapeKeyDown={onEscapeKeyDown}>
            <SheetTitle>Panel con select</SheetTitle>
            <SheetDescription>Opciones</SheetDescription>
            <button type="button">Campo</button>
          </SheetContent>
        </Sheet>,
      );

      const campo = screen.getByRole("button", { name: "Campo" });
      fireEvent.keyDown(campo, { key: "Escape" });
      expect(onEscapeKeyDown).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalled();
    } finally {
      listbox.remove();
    }
  });
});
