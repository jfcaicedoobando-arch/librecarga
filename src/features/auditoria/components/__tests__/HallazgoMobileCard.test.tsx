import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HallazgoMobileCard } from "../HallazgoMobileCard";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";

vi.mock("../HallazgoDetalleCell", () => ({
  HallazgoDetalleCell: ({ hallazgo }: { hallazgo: HallazgoAuditoria }) => <span>{hallazgo.detalle}</span>,
}));
vi.mock("../ExplicarHallazgoButton", () => ({
  ExplicarHallazgoButton: () => <button type="button">Explicar</button>,
}));

const hallazgo: HallazgoAuditoria = {
  embarque_id: "emb-1",
  expediente: "EXP-123",
  cliente_nombre: "ACME",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: null,
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta BL",
  documentos_faltantes: [],
};

const revisionRevisada = { estado_revision: "revisado" } as AuditoriaRevision;
const revisionProgreso = { estado_revision: "en_progreso" } as AuditoriaRevision;

describe("HallazgoMobileCard", () => {
  it("dispara selección, revisión y apertura de embarque deteniendo propagación", () => {
    const onToggleSelected = vi.fn();
    const onMarcarRevisado = vi.fn();
    const onAbrirEmbarque = vi.fn();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <HallazgoMobileCard
          hallazgo={hallazgo}
          revision={null}
          canWriteRevisiones
          selected={false}
          onToggleSelected={onToggleSelected}
          onMarcarRevisado={onMarcarRevisado}
          onAbrirEmbarque={onAbrirEmbarque}
          id="emb-1::docs_faltantes"
        />
      </div>,
    );

    expect(screen.getByText("Pendiente")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar hallazgo EXP-123" }));
    expect(onToggleSelected).toHaveBeenCalledWith("emb-1::docs_faltantes");
    parentClick.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "EXP-123" }));
    expect(onAbrirEmbarque).toHaveBeenCalledWith(hallazgo);

    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    expect(onMarcarRevisado).toHaveBeenCalledWith(hallazgo);

    const abrirBtn = screen.getByRole("button", { name: "Abrir embarque EXP-123" });
    expect(abrirBtn).toHaveClass("min-h-11", "min-w-11");
    fireEvent.click(abrirBtn);
    expect(onAbrirEmbarque).toHaveBeenCalledTimes(2);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("muestra estados Revisado y En progreso correctamente", () => {
    const { rerender } = render(
      <HallazgoMobileCard
        hallazgo={hallazgo}
        revision={revisionRevisada}
        canWriteRevisiones
        selected={false}
        onToggleSelected={vi.fn()}
        onMarcarRevisado={vi.fn()}
        onAbrirEmbarque={vi.fn()}
        id="id-1"
      />,
    );
    expect(screen.getByText("Revisado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver revisión" })).toBeInTheDocument();

    rerender(
      <HallazgoMobileCard
        hallazgo={hallazgo}
        revision={revisionProgreso}
        canWriteRevisiones={false}
        selected={false}
        onToggleSelected={vi.fn()}
        onMarcarRevisado={vi.fn()}
        onAbrirEmbarque={vi.fn()}
        id="id-1"
      />,
    );
    expect(screen.getByText("En progreso")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
