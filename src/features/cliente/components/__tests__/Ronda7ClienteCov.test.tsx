import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable } from "@/components/shared/DataTable";
import DialogContacto from "../DialogContacto";
import { embarqueColumns, type EmbarqueCliente } from "../clienteColumns";

describe("Ronda 7 — Cliente cobertura UI", () => {
  it("DialogContacto actualiza RFC, ubicación, dirección, contacto y teléfono con autocompletado", () => {
    render(
      <DialogContacto
        open
        onOpenChange={vi.fn()}
        contacto={null}
        onSave={vi.fn().mockResolvedValue(undefined)}
        isSaving={false}
      />,
    );
    const cambios: Array<[string, string, string]> = [
      ["Tax ID", "rfc", "XAXX010101000"],
      ["País", "pais", "México"],
      ["Ciudad", "ciudad", "CDMX"],
      ["Dirección", "direccion", "Av. Reforma 1"],
      ["Contacto", "contacto", "Ana Pérez"],
      ["Teléfono", "telefono", "5512345678"],
    ];
    for (const [label, name, value] of cambios) {
      const input = screen.getByLabelText(label);
      expect(input).toHaveAttribute("name", name);
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveValue(value);
    }
    expect(screen.getByLabelText("Tax ID")).toHaveAttribute("spellcheck", "false");
  });

  it("clienteColumns embarqueColumns muestra expediente en font-mono", () => {
    const rows: EmbarqueCliente[] = [
      {
        id: "e1",
        expediente: "EXP-2026-001",
        modo: "Marítimo",
        estado: "En tránsito",
        etd: "2026-12-01",
        eta: "2026-12-15",
        puerto_origen: "Manzanillo",
        aeropuerto_origen: null,
        ciudad_origen: null,
        puerto_destino: "Shanghái",
        aeropuerto_destino: null,
        ciudad_destino: null,
      },
    ];
    render(<DataTable columns={embarqueColumns} data={rows} rowKey={(r) => r.id} />);
    const celda = screen.getByText("EXP-2026-001").closest("td");
    expect(celda).toHaveClass("font-mono");
  });
});
