import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AgentePerfil from "../AgentePerfil";

const cambiar = vi.hoisted(() => vi.fn());
vi.mock("@/features/portal-agente/services/perfil", () => ({ actualizarPasswordAgente: cambiar }));
vi.mock("@/features/portal-agente/hooks", () => ({ useAgenteContext: () => ({ data: null }) }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));

it("bloquea el campo durante la actualización y conserva la captura cuando falla", async () => {
  let rechazar!: (error: Error) => void;
  cambiar.mockReturnValue(new Promise((_, reject) => { rechazar = reject; }));
  render(<AgentePerfil />);
  const campo = screen.getByLabelText("Nueva contraseña");
  fireEvent.change(campo, { target: { value: "cambio-local-fixture" } });
  fireEvent.change(screen.getByLabelText("Confirmar contraseña"), { target: { value: "cambio-local-fixture" } });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar contraseña" }));
  expect(campo).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Actualizando contraseña…");
  await act(async () => rechazar(new Error("Fallo simulado")));
  expect(campo).toBeEnabled();
  expect(campo).toHaveValue("cambio-local-fixture");
  expect(cambiar).toHaveBeenCalledExactlyOnceWith("cambio-local-fixture");
});

it("permite alternar visibilidad de Confirmar contraseña de forma independiente", () => {
  render(<AgentePerfil />);
  const nueva = screen.getByLabelText("Nueva contraseña");
  const confirmar = screen.getByLabelText("Confirmar contraseña");
  const toggleConfirmar = screen.getByRole("button", { name: "Mostrar confirmación de contraseña" });

  expect(nueva).toHaveAttribute("type", "password");
  expect(nueva).toHaveAttribute("name", "agente-nueva-password");
  expect(nueva).toHaveAttribute("spellcheck", "false");
  expect(confirmar).toHaveAttribute("type", "password");

  fireEvent.click(toggleConfirmar);
  expect(confirmar).toHaveAttribute("type", "text");
  expect(nueva).toHaveAttribute("type", "password");
  expect(screen.getByRole("button", { name: "Ocultar confirmación de contraseña" })).toHaveAttribute("aria-pressed", "true");
});
