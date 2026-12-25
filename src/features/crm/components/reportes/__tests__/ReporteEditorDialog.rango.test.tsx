import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ReporteEditorDialog } from "../ReporteEditorDialog";

vi.mock("@/features/crm/hooks/useEtapasPipeline", () => ({ useEtapasPipeline: () => ({ data: [] }) }));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

it("impide guardar fechas invertidas y permite fechas iguales", () => {
  const guardar = vi.fn();
  render(<ReporteEditorDialog open onOpenChange={vi.fn()} guardando={false} onGuardar={guardar} />);
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Reporte" } });
  fireEvent.change(screen.getByLabelText(/Creados desde/), { target: { value: "12/11/2026" } });
  fireEvent.change(screen.getByLabelText(/Creados hasta/), { target: { value: "11/11/2026" } });
  const boton = screen.getByRole("button", { name: "Guardar reporte" });
  expect(boton).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("La fecha inicial debe ser anterior o igual a la final.");
  fireEvent.click(boton);
  expect(guardar).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText(/Creados hasta/), { target: { value: "12/11/2026" } });
  fireEvent.click(boton);
  expect(guardar).toHaveBeenCalledWith(expect.objectContaining({
    filtro: expect.objectContaining({ desde: "2026-11-12", hasta: "2026-11-12" }),
  }));
});

it("cierra el diálogo al pulsar Cancelar", () => {
  const onOpenChange = vi.fn();
  render(<ReporteEditorDialog open onOpenChange={onOpenChange} guardando={false} onGuardar={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
