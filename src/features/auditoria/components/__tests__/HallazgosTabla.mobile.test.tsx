import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { HallazgosTabla } from "../HallazgosTabla";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

vi.mock("@/hooks/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/shared")>()),
  useIsMobile: () => true,
}));
vi.mock("../HallazgoDetalleCell", () => ({
  HallazgoDetalleCell: ({ hallazgo }: { hallazgo: HallazgoAuditoria }) => <span>{hallazgo.detalle}</span>,
}));
vi.mock("../ExplicarHallazgoButton", () => ({
  ExplicarHallazgoButton: () => null,
}));

const hallazgo: HallazgoAuditoria = {
  embarque_id: "emb-9",
  expediente: "EXP-999",
  cliente_nombre: "ACME",
  modo: "Marítimo",
  estado: "En tránsito",
  eta: null,
  regla: "docs_faltantes",
  severidad: "alto",
  detalle: "Falta carta porte",
  documentos_faltantes: [],
};

describe("HallazgosTabla vista móvil", () => {
  it("renderiza HallazgoMobileCard con id compuesto y propaga selección", () => {
    const onToggleSelected = vi.fn();
    render(
      <MemoryRouter>
        <HallazgosTabla
          visibles={[hallazgo]}
          start={0}
          revisiones={new Map()}
          canWriteRevisiones
          onMarcarRevisado={vi.fn()}
          onAsignarResponsable={vi.fn()}
          selectedIds={new Set(["emb-9::docs_faltantes"])}
          selectablesEnPagina={["emb-9::docs_faltantes"]}
          onToggleSelected={onToggleSelected}
          onToggleAllVisible={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("EXP-999")).toBeInTheDocument();
    expect(screen.getByText("Falta carta porte")).toBeInTheDocument();
    const cb = screen.getByRole("checkbox", { name: "Seleccionar hallazgo EXP-999" });
    expect(cb).toBeChecked();
    fireEvent.click(cb);
    expect(onToggleSelected).toHaveBeenCalledWith("emb-9::docs_faltantes");
  });
});
