import { describe, it, expect, vi } from "vitest";
import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { buildCarteraColumns, type CarteraRow } from "../carteraColumns";

function renderAccionesCell(row: CarteraRow) {
  const cols = buildCarteraColumns(vi.fn());
  const acciones = cols.find((c) => c.id === "acciones");
  const Cell = acciones?.cell as (ctx: { row: { original: CarteraRow } }) => ReactElement | null;
  return render(<>{Cell({ row: { original: row } })}</>);
}

const baseRow: CarteraRow = {
  factura_id: "f-1",
  numero: "FAC-001",
  cliente_id: "c-1",
  cliente_nombre: "Cliente Demo",
  embarque_id: "e-1",
  expediente: "EXP-1",
  fecha_emision: "2026-11-01",
  fecha_vencimiento: "2026-12-01",
  dias_vencido: 1,
  moneda: "MXN",
  total: 1000,
  pagado: 0,
  saldo: 1000,
  ultimo_contacto: null,
  estado: "Emitida",
  uuid_fiscal: "uuid-123",
};

describe("carteraColumns — recordatorio en borrador", () => {
  it("oculta Enviar recordatorio en documentos en Borrador o sin CFDI timbrado", () => {
    renderAccionesCell({ ...baseRow, estado: "Borrador", uuid_fiscal: null });
    expect(screen.queryByRole("button", { name: /Enviar recordatorio/i })).not.toBeInTheDocument();

    renderAccionesCell({ ...baseRow, estado: "Emitida", uuid_fiscal: null });
    expect(screen.queryByRole("button", { name: /Enviar recordatorio/i })).not.toBeInTheDocument();
  });

  it("muestra Enviar recordatorio en documentos timbrados", () => {
    renderAccionesCell(baseRow);
    expect(screen.getByRole("button", { name: /Enviar recordatorio/i })).toBeInTheDocument();
  });
});
