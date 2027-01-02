import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { FusionDocumentalButton } from "../FusionDocumentalButton";

const mocks = vi.hoisted(() => ({
  comparar: vi.fn(), fusionar: vi.fn(), complementar: vi.fn(), revisarCompras: vi.fn(), acuse: vi.fn(),
  vigente: true,
}));
vi.mock("../../services/consolidacion", () => ({
  previsualizarFusionComplementaria: mocks.revisarCompras,
  previsualizarFusionDocumental: mocks.comparar,
  consolidarFusionComplementaria: mocks.complementar,
  consolidarFusionDocumental: mocks.fusionar,
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mocks.acuse }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({ organizationId: "org", assertCurrent: vi.fn(), isCurrent: () => mocks.vigente }),
}));

const vista = {
  apto: true, bloqueos: [], revision: "revisada", consolidado: false,
  origen: { id: "origen", folio: "IMP140", master: "SO-1" },
  destino: { id: "destino", folio: "IMP222", master: "MBL-1" },
  house: "HBL-1", contenedor: "CONT-1", factura: "838", importe: 3305, moneda: "USD",
  costosOrigen: [{ concepto: "Costo presupuestado", proveedor: "Agente", moneda: "USD", monto: 220 }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.vigente = true;
});

function abrir(modalidad: "documental" | "complementaria" = "documental") {
  render(<QueryClientProvider client={new QueryClient()}>
    <FusionDocumentalButton org="org" id="origen" />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Fusionar expedientes" }));
  if (modalidad === "complementaria") {
    fireEvent.change(screen.getByLabelText("Modalidad de fusión"), { target: { value: modalidad } });
  }
  const destino = screen.getByLabelText("Folio del expediente que se conserva");
  fireEvent.change(destino, { target: { value: "IMP222" } });
  return { destino, confirmar: screen.getByRole("button", { name: `Confirmar fusión ${modalidad}` }) };
}

it("solicita revisión para el folio elegido y registra sólo el par revisado", async () => {
  mocks.comparar.mockResolvedValue(vista);
  mocks.fusionar.mockResolvedValue({ origen: vista.origen, destino: vista.destino, modalidad: "documental" });
  const { destino, confirmar } = abrir();
  expect(confirmar).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  expect(await screen.findByText("838 · USD 3305")).toBeVisible();
  expect(screen.getByText("Costo presupuestado · Agente · USD 220")).toBeVisible();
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

it("exige revisar cada renglón complementario y confirma sólo la asignación vigente", async () => {
  const gastos = {
    ...vista, modalidad: "complementaria", apto: false, revision: null, costos: [],
    costosOrigen: [
      { id: "costo-1", concepto: "Flete", proveedor: "Agente", moneda: "USD", monto: 100,
        factura: "X-48", facturaId: "x", ajuste: false, asignaciones: 1 },
      { id: "costo-2", concepto: "Ajuste de flete", proveedor: "Agente", moneda: "USD", monto: 10,
        factura: "X-48", facturaId: "x", ajuste: true, asignaciones: 1 },
    ],
    costosDestino: [{ id: "presupuesto", concepto: "Flete previsto", proveedor: "Agente", moneda: "USD", monto: 100 }],
  };
  const mapa = [{ origen: "costo-1", destino: "presupuesto" }, { origen: "costo-2", destino: null }];
  const primera = { ...gastos, apto: true, revision: "revisada-1", costos: mapa };
  const segunda = {
    ...primera, revision: "revisada-2",
    costos: [{ origen: "costo-1", destino: null }, { origen: "costo-2", destino: null }],
  };
  mocks.revisarCompras.mockResolvedValueOnce(gastos).mockResolvedValueOnce(primera).mockResolvedValueOnce(segunda);
  mocks.complementar.mockResolvedValue({ origen: vista.origen, destino: vista.destino, modalidad: "complementaria" });
  const { confirmar } = abrir("complementaria");
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  const flete = await screen.findByLabelText("Asignación de Flete");
  const revisar = screen.getByRole("button", { name: "Revisar asignación de compras" });
  expect(revisar).toBeDisabled();
  fireEvent.change(flete, { target: { value: "presupuesto" } });
  expect(revisar).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Asignación de Ajuste de flete"), { target: { value: "adicional" } });
  expect(confirmar).toBeDisabled();
  fireEvent.click(revisar);
  const motivo = "Los costos son de una operación y cuentan con comprobantes liquidados.";
  fireEvent.change(await screen.findByLabelText("Motivo y evidencia de la duplicidad"), { target: { value: motivo } });
  expect(confirmar).toBeEnabled();
  expect(mocks.revisarCompras).toHaveBeenNthCalledWith(1, "org", "origen", "IMP222", []);
  expect(mocks.revisarCompras).toHaveBeenNthCalledWith(2, "org", "origen", "IMP222", mapa);
  fireEvent.change(flete, { target: { value: "adicional" } });
  expect(confirmar).toBeDisabled();
  fireEvent.click(revisar);
  await waitFor(() => expect(confirmar).toBeEnabled());
  fireEvent.click(confirmar);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(mocks.complementar).toHaveBeenCalledExactlyOnceWith("org", segunda, motivo);
  expect(mocks.acuse).toHaveBeenCalledExactlyOnceWith(undefined, {
    title: "Fusión complementaria registrada",
    description: "IMP140 quedó como antecedente de IMP222.",
  });
  expect(mocks.fusionar).not.toHaveBeenCalled();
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

it("descarta una revisión si cambia la sesión antes de confirmar", async () => {
  mocks.comparar.mockResolvedValue(vista);
  const { confirmar } = abrir();
  fireEvent.click(screen.getByRole("button", { name: "Comparar expedientes" }));
  fireEvent.change(await screen.findByLabelText("Motivo y evidencia de la duplicidad"), {
    target: { value: "El documento relaciona la orden SO-1 con el Master MBL-1." },
  });
  expect(confirmar).toBeEnabled();
  mocks.vigente = false;
  fireEvent.click(confirmar);
  expect(await screen.findByText("Cambió la sesión activa. Vuelve a revisar los expedientes.")).toBeVisible();
  expect(mocks.fusionar).not.toHaveBeenCalled();
});
