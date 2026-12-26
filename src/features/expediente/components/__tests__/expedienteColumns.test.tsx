import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DataTable } from "@/components/shared/DataTable";
import { TooltipProvider } from "@/components/ui/tooltip";
import { expedienteColumns } from "../expedienteColumns";
import type { DocumentoExpediente } from "../../domain/expediente";

const doc: DocumentoExpediente = {
  id: "doc-1",
  tipo: "Carta bancaria",
  nombre: "carta-bancaria.pdf",
  archivo: "carta-bancaria.pdf",
  mime_type: "application/pdf",
  tamano_bytes: 2048,
  fecha_documento: "2026-10-01",
  fecha_vencimiento: "2027-01-15",
  notas: null,
  created_at: "2026-10-01T00:00:00Z",
};

describe("expedienteColumns", () => {
  it("expedienteColumns muestra la fecha de vencimiento con la clase semántica text-label", () => {
    const columns = expedienteColumns({ onDescargar: vi.fn(), onEliminar: vi.fn() });
    render(
      <TooltipProvider>
        <DataTable data={[doc]} columns={columns} rowKey={(d) => d.id} />
      </TooltipProvider>,
    );
    const fecha = screen.getByText(/15\/01\/2027|15 ene 2027/i);
    expect(fecha).toHaveClass("text-label", "tabular-nums");
  });
});
