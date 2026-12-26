/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Table, TableBody } from "@/components/ui/table";
import { VsRealFila } from "../VsRealFila";

describe("VsRealFila", () => {
  it("VsRealFila muestra badges de gasto sin presupuesto y exceso", () => {
    render(
      <Table>
        <TableBody>
          <VsRealFila
            striped={false}
            fila={{
              categoria_id: "c1",
              categoria_nombre: "Nómina",
              presupuesto_mxn: 1000,
              real_mxn: 1200,
              variacion_mxn: 200,
              cumplimiento_pct: 120,
            }}
          />
          <VsRealFila
            striped
            fila={{
              categoria_id: "c2",
              categoria_nombre: "Viajes",
              presupuesto_capturado: false,
              presupuesto_mxn: 0,
              real_mxn: 300,
              variacion_mxn: 300,
              cumplimiento_pct: 0,
            }}
          />
        </TableBody>
      </Table>,
    );
    expect(screen.getByText("Excede")).toBeInTheDocument();
    expect(screen.getByText("Viajes")).toBeInTheDocument();
  });
});
