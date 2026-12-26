import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DemoraMobileCard } from "../DemoraMobileCard";
import type { EditableRow } from "../tabDemorasColumns";

const row = {
  id: "cont-1",
  numero_contenedor: "MSCU1234567",
  orden: 1,
  tipo_contenedor: "40HC",
  fecha_descarga: "2026-05-01",
  fecha_devolucion: "2026-05-10",
  dias_libres_override: 7,
} as unknown as EditableRow;

describe("DemoraMobileCard", () => {
  it("actualiza descarga y devolución y permite limpiar fechas", () => {
    const setDraft = vi.fn();
    render(
      <DemoraMobileCard
        row={row}
        canEdit
        hasDraft={false}
        savingId={null}
        valorActual={(r, k) => (r as unknown as Record<string, never>)[k]}
        setDraft={setDraft}
        guardar={vi.fn()}
        tiposContenedor={[]}
      />,
    );

    const descarga = screen.getByRole("textbox", { name: /Fecha de descarga, contenedor MSCU1234567/i });
    const devolucion = screen.getByRole("textbox", { name: /Fecha de devolución, contenedor MSCU1234567/i });

    fireEvent.change(descarga, { target: { value: "02/05/2026" } });
    fireEvent.change(devolucion, { target: { value: "" } });

    expect(setDraft).toHaveBeenCalledWith("cont-1", { fecha_descarga: "2026-05-02" });
    expect(setDraft).toHaveBeenCalledWith("cont-1", { fecha_devolucion: null });
  });

  it("muestra fechas en solo lectura cuando canEdit es false", () => {
    render(
      <DemoraMobileCard
        row={row}
        canEdit={false}
        hasDraft={false}
        savingId={null}
        valorActual={(r, k) => (r as unknown as Record<string, never>)[k]}
        setDraft={vi.fn()}
        guardar={vi.fn()}
        tiposContenedor={[]}
      />,
    );

    expect(screen.queryByRole("button", { name: /Guardar demoras/i })).not.toBeInTheDocument();
    expect(screen.getByText("Fecha de descarga")).toBeInTheDocument();
    expect(screen.getByText("Fecha de devolución")).toBeInTheDocument();
  });

  it("deshabilita Guardar cuando una fecha tiene formato inválido", () => {
    render(
      <DemoraMobileCard
        row={row}
        canEdit
        hasDraft
        savingId={null}
        valorActual={(r, k) => (r as unknown as Record<string, never>)[k]}
        setDraft={vi.fn()}
        guardar={vi.fn()}
        tiposContenedor={[]}
      />,
    );

    const descarga = screen.getByRole("textbox", { name: /Fecha de descarga, contenedor MSCU1234567/i });
    const guardar = screen.getByRole("button", { name: /Guardar demoras/i });
    expect(guardar).toBeEnabled();
    fireEvent.change(descarga, { target: { value: "99/99/9999" } });
    fireEvent.blur(descarga);
    expect(guardar).toBeDisabled();
    fireEvent.change(descarga, { target: { value: "02/05/2026" } });
    fireEvent.blur(descarga);
    expect(guardar).toBeEnabled();
  });
});
