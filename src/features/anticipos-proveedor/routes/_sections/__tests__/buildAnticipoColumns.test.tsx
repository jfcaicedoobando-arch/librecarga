import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { buildAnticipoColumns } from "../buildAnticipoColumns";
import type { AnticipoProveedorRow } from "../../../hooks/useAnticiposProveedor";

function makeRow(overrides: Partial<AnticipoProveedorRow> = {}): AnticipoProveedorRow {
  return {
    id: "ant-1",
    fecha_anticipo: "2026-10-01",
    proveedor_nombre: "Naviera",
    embarque_id: null,
    embarque_expediente: null,
    monto: 1000,
    aplicado: 0,
    disponible: 1000,
    moneda: "MXN",
    estado: "disponible",
    ...overrides,
  } as unknown as AnticipoProveedorRow;
}

describe("buildAnticipoColumns", () => {
  const cols = buildAnticipoColumns({
    canEditFinance: true,
    onAplicar: vi.fn(),
    onCancelar: vi.fn(),
    onDevolver: vi.fn(),
    onVincularEmbarque: vi.fn(),
  });
  const embarqueCol = cols.find((c) => c.header === "Embarque")!;

  it("renderiza 'Sin embarque' cuando el anticipo no está ligado", () => {
    const row = makeRow({ embarque_id: null });
    render(
      embarqueCol.cell!({ getValue: () => null, row: { original: row } }),
      { wrapper: MemoryRouter },
    );
    expect(screen.getByText("Sin embarque")).toBeInTheDocument();
  });

  it("renderiza enlace al expediente cuando el anticipo tiene embarque", () => {
    const row = makeRow({ embarque_id: "emb-1", embarque_expediente: "EXP-1" });
    render(
      embarqueCol.cell!({ getValue: () => "EXP-1", row: { original: row } }),
      { wrapper: MemoryRouter },
    );
    expect(screen.getByRole("link", { name: "Ver embarque EXP-1" })).toHaveAttribute(
      "href",
      "/embarques/emb-1",
    );
  });
});
