import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { revokeAuthOperations } from "@/lib/auth/authOperationScope";
import type { EstadoPdf } from "../../services/estadoPdf";
import { RetirarEstadoPdf } from "../RetirarEstadoPdf";

const { rpc, invoke, onRetirado } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), onRetirado: vi.fn() }));
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc, functions: { invoke } }) }));

const cuenta = { id: "cuenta", organization_id: "org", banco: "BBVA", numero_cuenta: "012345", moneda: "USD" };
const estado: EstadoPdf = {
  id: crypto.randomUUID(), from: "2026-10-01", to: "2026-10-31", currency: "USD", status: "review",
  support: "sha256:" + "1".repeat(64), version: 2, deliveredVersion: 1, lectura: null,
};
const retirado = { ...estado, status: "withdrawn", version: 3, withdrawalReason: "Cuenta equivocada" };
const button = (name: string) => screen.getByRole("button", { name });
function abrir() {
  render(<RetirarEstadoPdf cuenta={cuenta} estado={estado} disabled={false} onRetirado={onRetirado} />);
  fireEvent.click(button("Retirar PDF"));
  expect(button("Confirmar retiro")).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Motivo del retiro/), { target: { value: "  Cuenta equivocada  " } });
}
beforeEach(() => {
  vi.resetAllMocks();
  rpc.mockResolvedValue({ data: retirado });
  invoke.mockRejectedValue(new Error("sin respuesta"));
});

it.each(["withdrawn", "verified"] as const)("no ofrece retirar una versión %s", (status) => {
  render(<RetirarEstadoPdf cuenta={cuenta} estado={{ ...estado, status }} disabled={false} onRetirado={onRetirado} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("permite desistir sin generar versiones", () => {
  abrir();
  fireEvent.click(button("Cancelar"));
  expect(button("Retirar PDF")).toBeEnabled();
  expect(rpc).not.toHaveBeenCalled();
});

it("confirma sólo la versión revisada y conserva el retiro si falta acuse", async () => {
  abrir();
  fireEvent.click(button("Confirmar retiro"));
  await waitFor(() => expect(onRetirado).toHaveBeenCalledTimes(2));
  expect(rpc).toHaveBeenCalledWith("banco_estado_pdf", {
    p_accion: "retirar", p_cuenta: cuenta.id, p_datos: { id: estado.id, version: 2, motivo: "Cuenta equivocada" },
  });
  expect(invoke).toHaveBeenCalledWith("librepaq-sync", {
    body: { action: "statement", id: estado.id, cuenta: cuenta.id },
  });
});

it("no repite el envío de un retiro ya confirmado", async () => {
  rpc.mockResolvedValue({ data: { ...retirado, deliveredVersion: 3 } });
  abrir();
  fireEvent.click(button("Confirmar retiro"));
  await waitFor(() => expect(onRetirado).toHaveBeenCalledOnce());
  expect(invoke).not.toHaveBeenCalled();
});

it("muestra mensajes seguros al recibir un conflicto o una respuesta incompleta", async () => {
  rpc.mockResolvedValueOnce({ error: { message: "LC_PDF_VERSION" } })
    .mockResolvedValueOnce({ data: estado }).mockResolvedValueOnce({ data: null });
  abrir();
  for (const mensaje of [/versión más reciente/, /versión actual/, /Actualiza la lista/]) {
    fireEvent.click(button("Confirmar retiro"));
    expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
  }
  expect(invoke).not.toHaveBeenCalled();
});

it("no continúa la operación con otra sesión", async () => {
  abrir();
  fireEvent.click(button("Confirmar retiro"));
  revokeAuthOperations();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(onRetirado).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});
