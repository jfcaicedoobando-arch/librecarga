import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Bandeja, Linea } from "../../domain/evidencia";
import { DistribuirEvidencia } from "../DistribuirEvidencia";

const { libro, vigente } = vi.hoisted(() => ({ libro: vi.fn(), vigente: vi.fn() }));
vi.mock("../../services/libroPagos", () => ({ fetchLibroPagos: libro }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({
    userId: "usuario", organizationId: "organizacion", generation: 1, assertCurrent: vi.fn(), isCurrent: vigente,
  }),
}));

const fecha = "2026-09-10";
const linea: Linea = {
  id: "linea", fecha, importe: 100, referencia: "Ref", concepto: "Entrada", saldo: null,
  archivo: "qa", ocurrencia: 1, revision: null, vinculos: [], versionLinea: "l",
};
function preparar(importes = [40, 60]) {
  const movimientos = importes.map((importe, i) => ({
    fecha, id: "m" + i, concepto: "Cobro " + i, referencia: "Ref", aplicado: 0, importe, version: "v", versionSaldo: "s",
  }));
  const pagos = movimientos.map((m, i) => ({
    fecha, tipo: "cobro", id: "p" + i, movimiento_id: m.id, importe: m.importe, monto: m.importe,
    cuenta_bancaria_id: "cuenta", contraparte: "Cliente QA", contraparte_id: "c", documento_id: "f" + i,
    documento_folio: "F" + i, moneda: "USD", estado_rep: "Timbrado", lote_id: null,
  }));
  const datos: Bandeja = { moneda: "USD", cierre: null, movimientos, filas: [linea] };
  const client = new QueryClient();
  const enviar = vi.fn();
  const componente = (pendiente = false) => (
    <QueryClientProvider client={client}>
      <DistribuirEvidencia linea={linea} datos={datos} cuenta="cuenta" detalle="Aviso" aclaracion={false} enviar={enviar}
        avisoId={pendiente ? undefined : "aviso-vigente"} irANota={vi.fn()}
        expediente={partidas => <div>Expediente con {partidas.length} partidas</div>}
        soportePendiente={() => pendiente} />
    </QueryClientProvider>
  );
  libro.mockResolvedValue({ pagos });
  return { pagos, enviar, componente };
}

beforeEach(() => {
  libro.mockReset();
  vigente.mockReset().mockReturnValue(true);
});
const revisar = async () => fireEvent.click(await screen.findByRole("button", { name: "Revisar grupo 1" }));
const confirmar = () => screen.getByRole("button", { name: "Confirmar distribución completa de USD 100.00" });

it("solo confirma una selección con expediente y revalida los cobros en la misma empresa", async () => {
  const { componente, enviar } = preparar();
  const { rerender } = render(componente(true));
  expect(screen.getByText("Expediente con 0 partidas")).toBeInTheDocument();
  await revisar();
  expect(libro).toHaveBeenCalledWith(fecha, fecha, "organizacion");
  expect(screen.getByText(/Misma referencia/)).toBeInTheDocument();
  expect(screen.getByText("USD 40.00 + USD 60.00")).toBeInTheDocument();
  expect(screen.getByText("Expediente con 2 partidas")).toBeInTheDocument();
  expect(screen.getByText("Pendiente actual del PDF USD 100.00")).toBeInTheDocument();
  expect(screen.getByText("Por aplicar USD 0.00")).toBeInTheDocument();
  expect(screen.getByText("Disponible USD 0.00")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no coincide" } });
  expect(screen.getByText(/Con importe fuera del filtro: 2/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }));
  expect(screen.getByText("Pendiente en el banco USD 0.00")).toBeVisible();
  expect(screen.getByText("Grupo seleccionado")).toBeVisible();
  expect(screen.getByText(/Completa el expediente/)).toBeInTheDocument();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
  rerender(componente());
  fireEvent.click(confirmar());
  await waitFor(() => expect(enviar).toHaveBeenCalledWith("confirmar", {
    modo: "remesa", expediente: true, avisoId: "aviso-vigente", partidas: [
      expect.objectContaining({ movimiento: "m0", importe: 40, versionSaldo: "s", versionLinea: "l" }),
      expect.objectContaining({ movimiento: "m1", importe: 60, versionSaldo: "s", versionLinea: "l" }),
    ],
  }));
  expect(libro).toHaveBeenCalledTimes(2);
});

it("inhabilita una selección que cambió antes de confirmar y permite limpiarla", async () => {
  const { componente, enviar, pagos } = preparar();
  render(componente());
  await revisar();
  libro.mockResolvedValue({ pagos: [pagos[0], { ...pagos[1], documento_id: "otra" }] });
  fireEvent.click(confirmar());
  expect(await screen.findByText(/Cambió el grupo/)).toBeInTheDocument();
  expect(confirmar()).toBeDisabled();
  expect(enviar).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Limpiar reparto" }));
  expect(screen.getByText("Por aplicar USD 100.00")).toBeInTheDocument();
});

it("cancela si cambió la sesión mientras se consultaba el libro", async () => {
  const { componente, enviar } = preparar();
  render(componente());
  await revisar();
  vigente.mockReturnValue(false);
  fireEvent.click(confirmar());
  await waitFor(() => expect(vigente).toHaveBeenCalled());
  expect(enviar).not.toHaveBeenCalled();
});

it("conserva la distribución manual y advierte el remanente del auxiliar aunque falle la consulta", async () => {
  const { componente, enviar } = preparar([100.5]);
  libro.mockRejectedValue(new Error("Sin libro"));
  render(componente(true));
  expect(await screen.findByText(/No se pudo consultar/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Aplicar USD 100.00" }));
  expect(screen.getByText("Por aplicar USD 0.00")).toBeInTheDocument();
  expect(screen.getByText("Disponible USD 0.50")).toBeInTheDocument();
  expect(screen.getByText(/Revisar diferencia/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Vincular abono por USD 100.00" }));
  expect(enviar).toHaveBeenCalledWith("confirmar", {
    modo: "remesa", partidas: [expect.objectContaining({ movimiento: "m0", importe: 100 })],
  });
});

it("señala empates y búsquedas limitadas sin completar el formulario", async () => {
  const { componente, enviar } = preparar(Array(6).fill(50));
  render(componente());
  expect(await screen.findByText(/Hay varias combinaciones/)).toBeInTheDocument();
  expect(screen.getByText(/Búsqueda limitada/)).toBeInTheDocument();
  expect(screen.getByText("Sin selección")).toBeInTheDocument();
  expect(enviar).not.toHaveBeenCalled();
});

it("permite los integrantes con cuenta solo en el apunte de lote, sin mezclar otra cuenta", async () => {
  const { componente, pagos } = preparar([100]);
  const pago = { ...pagos[0], cuenta_bancaria_id: null, lote_id: "lote", monto: 50 };
  libro.mockResolvedValue({ pagos: [
    pago, { ...pago, id: "p1", documento_id: "f1", documento_folio: "F1" },
    { ...pago, id: "p2", cuenta_bancaria_id: "otra" },
  ] });
  render(componente());
  await revisar();
  expect(screen.getByText("Cliente QA · F0, F1")).toBeInTheDocument();
  expect(screen.getByText("Expediente con 1 partidas")).toBeInTheDocument();
});
