import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { FusionDocumentalButton } from "../FusionDocumentalButton";

const mocks = vi.hoisted(() => ({ comparar: vi.fn(), fusionar: vi.fn() }));
vi.mock("../../services/consolidacion", () => ({
  previsualizarFusionDocumental: mocks.comparar,
  consolidarFusionDocumental: mocks.fusionar,
}));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({ organizationId: "org", assertCurrent: vi.fn(), isCurrent: () => true }),
}));

const vista = {
  apto: true, bloqueos: [], revision: "revisada", consolidado: false,
  origen: { id: "origen", folio: "IMP140", master: "SO-1" },
  destino: { id: "destino", folio: "IMP222", master: "MBL-1" },
  house: "HBL-1", contenedor: "CONT-1", factura: "838", importe: 3305, moneda: "USD", costosOrigen: [],
};

beforeEach(() => vi.resetAllMocks());

function abrir() {
  render(<QueryClientProvider client={new QueryClient()}>
    <FusionDocumentalButton org="org" id="origen" />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Fusionar duplicado documental" }));
  const destino = screen.getByLabelText("Folio del expediente que se conserva");
  fireEvent.change(destino, { target: { value: "IMP222" } });
  return { destino, confirmar: screen.getByRole("button", { name: "Confirmar fusión documental" }) };
}

it("solicita revisión para el folio elegido y registra sólo el par revisado", async () => {
  mocks.comparar.mockResolvedValue(vista);
  mocks.fusionar.mockResolvedValue({});
  const { destino, confirmar } = abrir();
  expect(confirmar).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  expect(await screen.findByText("838 · USD 3305")).toBeVisible();
  expect(mocks.comparar).toHaveBeenCalledWith("org", "origen", "IMP222");
  const motivo = "El BL original muestra la orden y el Master de la misma operación.";
  fireEvent.change(screen.getByLabelText("Motivo y evidencia de la duplicidad"), { target: { value: motivo } });
  expect(confirmar).toBeEnabled();
  fireEvent.change(destino, { target: { value: "IMP223" } });
  expect(confirmar).toBeDisabled();
  fireEvent.change(destino, { target: { value: "IMP222" } });
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  await waitFor(() => expect(confirmar).toBeEnabled());
  fireEvent.click(confirmar);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(mocks.fusionar).toHaveBeenCalledExactlyOnceWith("org", vista, motivo);
});

it("muestra el bloqueo del servidor y no registra la fusión", async () => {
  mocks.comparar.mockResolvedValue({ ...vista, apto: false, revision: null, bloqueos: ["El duplicado tiene un cobro."] });
  const { confirmar } = abrir();
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  expect(await screen.findByText("El duplicado tiene un cobro.")).toBeVisible();
  expect(confirmar).toBeDisabled();
  expect(mocks.fusionar).not.toHaveBeenCalled();
});

it("pide comparar otra vez cuando el servidor detecta una revisión vencida", async () => {
  mocks.comparar.mockResolvedValue(vista);
  mocks.fusionar.mockRejectedValue({ code: "40001" });
  const { confirmar } = abrir();
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  fireEvent.change(await screen.findByLabelText("Motivo y evidencia de la duplicidad"), {
    target: { value: "El documento relaciona la orden SO-1 con el Master MBL-1." },
  });
  fireEvent.click(confirmar);
  expect(await screen.findByText("La revisión cambió. Vuelve a comparar los expedientes.")).toBeVisible();
  expect(confirmar).toBeDisabled();
  expect(mocks.fusionar).toHaveBeenCalledTimes(1);
});
