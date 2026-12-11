import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import AgenteTarifas from "../AgenteTarifas";

const { consulta, dialogo } = vi.hoisted(() => ({ consulta: vi.fn(), dialogo: vi.fn() }));
vi.mock("@/features/costeo/services/topTarifas", () => ({ fetchRecargosDeTarifa: consulta }));
vi.mock("@/features/costeo", async () => ({
  NuevaTarifaMultimodoDialog: (props: unknown) => { dialogo(props); return null; },
  ...(await import("@/features/costeo/utils/vigenciaTarifa")),
}));
vi.mock("@/features/portal-agente/components/AgenteTarifaForm", () => ({ AgenteTarifaForm: () => null }));
vi.mock("@/features/portal-agente/hooks", () => ({
  useAgenteContext: () => ({ data: { agenteId: "ag", agenteNombre: "Agente", organizationId: "org" } }),
  useAgenteTarifas: () => ({ data: [{
    id: "tarifa", modo: "Aéreo", agente_nombre: "Agente", aeropuerto_origen: "MEX", aeropuerto_destino: "LAX",
    flete_base: 5, moneda: "USD", estado: "vigente", estado_aprobacion: "vigente",
    vigente_desde: "2026-01-01", vigente_hasta: "2030-12-31", tramos: [{ desde_kg: 100, precio: 3 }],
  }] }),
}));

it("OP116-002: Duplicar como nueva entrega tramos y recargos al diálogo multimodo del mismo agente", async () => {
  consulta.mockResolvedValueOnce([{ id: "recargo", tarifa_id: "tarifa", concepto: "Manejo", monto: 35,
    lado: "origen", moneda: "MXN", minimo: 10, ambito: "local", aplica_impuesto: true, proveedor: "Agencia" }]);
  render(<MemoryRouter><AgenteTarifas /></MemoryRouter>);
  fireEvent.keyDown(screen.getByRole("button", { name: /Acciones de la tarifa/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicar como nueva" }));
  await waitFor(() => expect(dialogo).toHaveBeenCalledWith(expect.objectContaining({
    open: true, organizationIdOverride: "org", agenteIdFijo: "ag",
    inicial: expect.objectContaining({ modo: "Aéreo", flete_base: 5, tramos: [{ desde_kg: 100, precio: 3 }] }),
    recargosIniciales: [{
      concepto: "Manejo", lado: "origen", monto: 35, moneda: "MXN", minimo: 10, ambito: "local",
      aplica_impuesto: true, proveedor: "Agencia", incluido_en_total: true, base: "por_unidad",
    }],
  })));
  expect(consulta).toHaveBeenCalledWith("tarifa");
});
