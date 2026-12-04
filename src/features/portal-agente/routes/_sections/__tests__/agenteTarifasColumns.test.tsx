/**
 * El agente debe ver, en su propia lista, que su borrador ya tiene la vigencia
 * vencida (antes sólo decía "Borrador" y parecía aprobable).
 */
import { describe, it, expect, vi } from "vitest";
import type { ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { AgenteTarifaAcciones, buildAgenteTarifasColumns, EstadoConVigencia } from "../agenteTarifasColumns";
import type { AgenteTarifaRow } from "@/features/portal-agente/services";

function fila(vigenteHasta: string): AgenteTarifaRow {
  return {
    id: "t1",
    naviera_id: "n1",
    naviera_nombre: "MAERSK",
    ruta_id: "r1",
    puerto_origen_nombre: "Shanghai",
    puerto_destino_nombre: "Manzanillo",
    tipo_contenedor_id: "c1",
    tipo_contenedor_nombre: "40HC",
    flete_base: 1000,
    vigente_desde: "2026-07-01",
    vigente_hasta: vigenteHasta,
    dias_libres_demoras: 7,
    transit_time_dias: 28,
    notas: null,
    estado: "vigente",
    estado_aprobacion: "borrador",
    motivo_rechazo: null,
  } as unknown as AgenteTarifaRow;
}

function renderEstado(vigenteHasta: string) {
  const cols = buildAgenteTarifasColumns({ onEditar: vi.fn(), onDuplicar: vi.fn() });
  const col = cols.find((c) => c.id === "estado");
  expect(col).toBeTruthy();
  const cell = col?.cell as (ctx: { row: { original: AgenteTarifaRow } }) => ReactElement;
  render(<>{cell({ row: { original: fila(vigenteHasta) } })}</>);
}

describe("agenteTarifasColumns — aviso de vigencia", () => {
  it("una aprobada futura se muestra programada, no vigente", () => {
    render(<EstadoConVigencia t={{ ...fila("2999-12-31"), estado_aprobacion: "vigente", vigente_desde: "2999-01-01" }} />);
    expect(screen.getByText("Programada")).toBeInTheDocument();
    expect(screen.getByText(/Aprobada · inicia/)).toBeInTheDocument();
    expect(screen.queryByText("Vigente")).not.toBeInTheDocument();
  });
  it("muestra advertencia cuando el borrador ya venció", () => {
    renderEstado("2000-01-01");
    expect(screen.getByText(/vigencia vencida/i)).toBeTruthy();
  });

  it("no muestra advertencia cuando la vigencia sigue activa", () => {
    renderEstado("2999-12-31");
    expect(screen.queryByText(/vigencia vencida/i)).toBeNull();
  });

  it("muestra badge Borrador (no Pendiente) en filas en estado borrador", () => {
    render(<EstadoConVigencia t={fila("2999-12-31")} />);
    expect(screen.getByText("Borrador")).toBeInTheDocument();
    expect(screen.queryByText("Pendiente")).not.toBeInTheDocument();
  });

  it("omite Editar en el menú de acciones para tarifas vigentes y conserva Duplicar como nueva", () => {
    const vigente = { ...fila("2999-12-31"), estado_aprobacion: "vigente" };
    render(<AgenteTarifaAcciones t={vigente} onEditar={vi.fn()} onDuplicar={vi.fn()} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: /Acciones de la tarifa/ }));
    expect(screen.getByText("Duplicar como nueva")).toBeInTheDocument();
    expect(screen.queryByText(/^Editar/)).not.toBeInTheDocument();
  });
});
