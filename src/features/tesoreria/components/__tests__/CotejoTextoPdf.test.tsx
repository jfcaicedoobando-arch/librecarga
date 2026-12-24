import { webcrypto } from "node:crypto";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { evidenciaTextoPdf } from "../../../../../supabase/functions/parse-bank-statement/cotejoTextoPdf.ts";
import { cotejarOriginal } from "../../services/cotejoOriginal";
import type { EstadoPdf } from "../../services/estadoPdf";
import { EditorEstadoPdf } from "../EditorEstadoPdf";

vi.mock("../../services/cotejoOriginal", () => ({ cotejarOriginal: vi.fn() }));

const cuenta = { id: "cuenta", organization_id: "org", banco: "BBVA", numero_cuenta: "00004321", moneda: "MXN" };
const estado: EstadoPdf = {
  id: crypto.randomUUID(), status: "review", version: 2, deliveredVersion: 2, support: "sha256:" + "1".repeat(64),
  from: "2026-10-01", to: "2026-10-31", currency: "MXN",
  lectura: {
    from: "2026-10-01", to: "2026-10-31", currency: "MXN", accountLast4: "4321", bank: "BBVA",
    pages: 1, readPages: [1], opening: 100, closing: 95, debits: 5, debitCount: 1, credits: 0, creditCount: 0,
    lines: [{ id: crypto.randomUUID(), page: 1, date: "2026-10-01", amount: -5, reference: "BBBB", description: "Cuota" }],
    status: "review",
  },
};
const guardar = vi.fn();
function montar() {
  return render(<EditorEstadoPdf cuenta={cuenta} estado={estado} ocupado={false} obsoleto={false} cerrar={vi.fn()} guardar={guardar} />);
}
const aceptar = () => screen.getByLabelText(/Cotejé los saldos/);
const revisar = () => screen.getByLabelText(/Revisé cada diferencia/);
const boton = () => screen.getByRole("button", { name: "Comprobar cifras" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("Worker", class {});
  vi.stubGlobal("crypto", webcrypto);
  vi.mocked(cotejarOriginal).mockResolvedValue(evidenciaTextoPdf([["2026-10-01 AAAA Cargo 5.00"]]));
});
afterEach(() => vi.unstubAllGlobals());

it("exige revisión adicional del conflicto y descarta la excepción al editar", async () => {
  montar();
  await screen.findByText(/Diferencias por revisar/);
  expect(aceptar()).toBeDisabled();
  fireEvent.click(revisar());
  expect(boton()).toBeDisabled();
  fireEvent.click(aceptar());
  expect(boton()).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Descripción"), { target: { value: "Otra cuota" } });
  expect(revisar()).not.toBeChecked();
  expect(aceptar()).toBeDisabled();
  expect(boton()).toBeDisabled();
  expect(guardar).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Referencia"), { target: { value: "AAAA" } });
  expect(screen.queryByLabelText(/Revisé cada diferencia/)).toBeNull();
  expect(aceptar()).not.toBeChecked();
  fireEvent.click(aceptar());
  fireEvent.click(boton());
  expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ status: "verified" }));
  expect(cotejarOriginal).toHaveBeenCalledTimes(1);
});

it("impide comprobar mientras se recupera el original o si no coincide su huella, pero deja guardar borradores", async () => {
  vi.mocked(cotejarOriginal).mockResolvedValue("no-verificado");
  montar();
  expect(aceptar()).toBeDisabled();
  await screen.findByText(/No se pudo verificar el original/);
  expect(aceptar()).toBeDisabled();
  expect(boton()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
  expect(guardar).toHaveBeenCalledWith(estado.lectura);
});

it("avisa al faltar texto, exige cotejo manual y cancela al cerrar el editor", async () => {
  vi.mocked(cotejarOriginal).mockResolvedValue("no-comparable");
  const editor = montar();
  await screen.findByText(/Sin texto comparable/);
  expect(aceptar()).toBeEnabled();
  expect(boton()).toBeDisabled();
  fireEvent.click(aceptar());
  expect(boton()).toBeEnabled();
  editor.unmount();
  expect(vi.mocked(cotejarOriginal).mock.calls[0][3].aborted).toBe(true);
});