import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MetasActividadEditor from "../MetasActividadEditor";
import PresupuestoCrmEditor from "../PresupuestoCrmEditor";

const hooks = vi.hoisted(() => ({
  metas: { data: [], isLoading: false, isError: false, refetch: vi.fn() },
  guardarMeta: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false, variables: undefined as undefined | { periodo: string } },
  presupuesto: { data: [{ mes: 1, monto: 1000, moneda: "MXN" }], isLoading: false, isError: false, refetch: vi.fn() },
  guardarPresupuesto: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false, variables: undefined as undefined | { anio: number; mes: number } },
}));

vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => ({ organizationId: "org-1" }) }));
vi.mock("@/features/crm/hooks/useHigienePipeline", () => ({
  useMetasActividad: () => hooks.metas,
  useGuardarMetaActividad: () => hooks.guardarMeta,
  usePresupuestoCrm: () => hooks.presupuesto,
  useGuardarPresupuestoMes: () => hooks.guardarPresupuesto,
}));

describe("MetasActividadEditor y PresupuestoCrmEditor", () => {
  it("muestra loading/error en metas y guarda borrador", async () => {
    hooks.metas = { data: [], isLoading: true, isError: false, refetch: vi.fn() };
    const { rerender } = render(<MetasActividadEditor />);
    expect(screen.getByRole("status")).toBeInTheDocument();

    hooks.metas = { data: [], isLoading: false, isError: true, refetch: vi.fn() };
    rerender(<MetasActividadEditor />);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(hooks.metas.refetch).toHaveBeenCalledTimes(1);

    hooks.metas = { data: [], isLoading: false, isError: false, refetch: vi.fn() };
    rerender(<MetasActividadEditor />);
    const input = screen.getByLabelText("ICP validados para Semanal");
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Guardar" })[0]);
    await waitFor(() => expect(hooks.guardarMeta.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ periodo: "semanal", icp_validados: 5 })));
  });

  it("muestra error con retry en presupuesto y guarda monto con tabular-nums", async () => {
    hooks.presupuesto = { data: [], isLoading: false, isError: true, refetch: vi.fn() };
    const { rerender } = render(<PresupuestoCrmEditor />);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(hooks.presupuesto.refetch).toHaveBeenCalledTimes(1);

    hooks.presupuesto = { data: [{ mes: 1, monto: 1000, moneda: "MXN" }], isLoading: false, isError: false, refetch: vi.fn() };
    rerender(<PresupuestoCrmEditor />);
    const input = screen.getByLabelText("Presupuesto de Enero");
    expect(input).toHaveClass("tabular-nums");
    fireEvent.change(input, { target: { value: "2500" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Guardar" })[0]);
    await waitFor(() => expect(hooks.guardarPresupuesto.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ mes: 1, monto: 2500 })));
  });
});
