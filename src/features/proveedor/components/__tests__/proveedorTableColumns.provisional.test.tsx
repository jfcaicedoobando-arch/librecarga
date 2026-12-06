import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { proveedorColumns } from "../proveedorTableColumns";
import type { ProveedorListItem } from "@/features/proveedor/hooks";

type RowConEstadoAlta = ProveedorListItem & { estado_alta?: string | null };

function renderNombreCell(row: RowConEstadoAlta) {
  const col = proveedorColumns[0];
  const cellFn = col.cell as (ctx: { row: { original: RowConEstadoAlta } }) => ReactNode;
  return render(<TooltipProvider>{cellFn({ row: { original: row } })}</TooltipProvider>);
}

const baseRow: RowConEstadoAlta = {
  id: "p-1",
  nombre: "Naviera Temporal",
  tipo: "Naviera",
  rfc: "",
  contacto: "",
  moneda_preferida: "USD",
  origen_proveedor: "Extranjero",
  categoria: null,
  subtipo_gasto: null,
  total_operaciones: 0,
  monto_pendiente: 0,
};

describe("proveedorTableColumns · badge Provisional", () => {
  it("muestra el badge Provisional cuando estado_alta es provisional", () => {
    renderNombreCell({ ...baseRow, estado_alta: "provisional" });
    expect(screen.getByText("Provisional")).toBeInTheDocument();
  });

  it("no muestra el badge Provisional para proveedores aprobados", () => {
    renderNombreCell({ ...baseRow, estado_alta: "aprobado" });
    expect(screen.queryByText("Provisional")).not.toBeInTheDocument();
  });
});
