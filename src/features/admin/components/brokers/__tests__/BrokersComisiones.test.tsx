import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BrokersComisiones } from "../BrokersComisiones";

const mocks = vi.hoisted(() => ({ pagar: vi.fn(), liquidar: vi.fn(), aprobar: vi.fn() }));
vi.mock("@/features/admin/hooks/useBrokerComisiones", () => ({
  useResumenComisionesBroker: () => ({
    data: Array.from({ length: 501 }, (_, i) => ({
      broker_id: String(i), broker: "Broker " + i, devengado_mxn: i === 500 ? 10 : 0, liquidado_pendiente_mxn: 0, pagado_mxn: 0,
    })),
  }),
  useLiquidacionesBroker: () => ({
    data: Array.from({ length: 201 }, (_, i) => ({
      id: String(i), broker: i === 200 ? "Broker 500" : "Broker " + i,
      estado: "Pendiente", periodo: "2026-12", total_mxn: i + 1, revision: i === 200, aprobada: i !== 1,
    })),
  }),
  useLiquidarBroker: () => ({ mutate: mocks.liquidar, isPending: false }),
  useAprobarLiquidacionBroker: () => ({ mutate: mocks.aprobar, isPending: false }),
  usePagarLiquidacionBroker: () => ({ mutateAsync: mocks.pagar, isPending: false }),
  useRecalcularComisionesBroker: () => ({}),
}));

it("COM-09 navega con los controles reales hasta los últimos brokers y liquidaciones", () => {
  render(<BrokersComisiones />);
  expect(screen.getByText("Página 1 de 11")).toBeVisible();
  const finales = screen.getAllByRole("button", { name: "Última página" });
  fireEvent.click(finales[0]);
  fireEvent.click(finales[1]);
  expect(screen.getByText("Página 11 de 11")).toBeVisible();
  expect(screen.getByText("Página 5 de 5")).toBeVisible();
  expect(screen.getAllByText("Broker 500")).toHaveLength(2);
});

it("RC116-002/005 · encuentra la última liquidación en revisión sin ofrecer pagarla", async () => {
  render(<BrokersComisiones />);
  expect(screen.getByText(/pendientes y recuperaciones \(201\)/)).toBeVisible();
  expect(screen.queryByText("Broker 500")).toBeNull();
  fireEvent.change(screen.getByLabelText("Buscar por broker"), { target: { value: "Broker 500" } });
  expect(await screen.findByText("Revisar partidas antes de pagar")).toBeVisible();
  expect(screen.getAllByText("Broker 500")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Marcar pagada" })).toBeNull();
  expect(screen.getByRole("button", { name: "Liquidar mes" })).toBeEnabled();
});

it("mantiene abierto el diálogo de pago si mutateAsync falla y lo cierra al confirmar o cancelar", async () => {
  const { waitFor, within } = await import("@testing-library/react");
  mocks.pagar.mockRejectedValueOnce(new Error("falló pago")).mockResolvedValueOnce(undefined);
  render(<BrokersComisiones />);
  fireEvent.click(screen.getAllByRole("button", { name: "Marcar pagada" })[0]);
  let dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "SPEI-123" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Marcar pagada" }));
  await waitFor(() => expect(mocks.pagar).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  const confirmar = await screen.findByRole("alertdialog");
  fireEvent.click(within(confirmar).getByRole("button", { name: /Descartar/i }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  fireEvent.click(screen.getAllByRole("button", { name: "Marcar pagada" })[0]);
  dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "SPEI-456" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Marcar pagada" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("BrokersComisiones confirma Liquidar mes con ConfirmActionDialog y cierra al cancelar o completar", async () => {
  const { act, waitFor, within } = await import("@testing-library/react");
  mocks.liquidar.mockReset();
  render(<BrokersComisiones />);
  fireEvent.change(screen.getByLabelText("Buscar por broker"), { target: { value: "Broker 500" } });
  fireEvent.click(await screen.findByRole("button", { name: "Liquidar mes" }));
  let alerta = await screen.findByRole("alertdialog");
  fireEvent.click(within(alerta).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(mocks.liquidar).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Liquidar mes" }));
  alerta = await screen.findByRole("alertdialog");
  fireEvent.click(within(alerta).getByRole("button", { name: "Liquidar mes" }));
  expect(mocks.liquidar).toHaveBeenCalledTimes(1);
  const [, opciones] = mocks.liquidar.mock.calls[0] as [unknown, { onSuccess: () => void }];
  act(() => opciones.onSuccess());
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
});

it("sin aprobación no ofrece pagar la liquidación del broker: primero se aprueba", async () => {
  const { within } = await import("@testing-library/react");
  mocks.aprobar.mockReset();
  render(<BrokersComisiones />);
  fireEvent.change(screen.getByLabelText("Buscar por broker"), { target: { value: "Broker 1" } });
  const fila = (await screen.findAllByRole("row")).find((r) => within(r).queryByText("Broker 1") && within(r).queryByText("2026-12"))!;
  expect(within(fila).queryByRole("button", { name: "Marcar pagada" })).toBeNull();
  fireEvent.click(within(fila).getByRole("button", { name: "Aprobar" }));
  const alerta = await screen.findByRole("alertdialog");
  fireEvent.click(within(alerta).getByRole("button", { name: "Aprobar" }));
  expect(mocks.aprobar).toHaveBeenCalledWith("1", expect.anything());
});
