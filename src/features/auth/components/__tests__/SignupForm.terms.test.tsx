import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { COPY_VALIDACION } from "@/lib/copy/publicoCopy";
import { SignupForm } from "../SignupForm";

const signup = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/services", () => ({ signUpWithEmail: signup }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
afterEach(cleanup);

it("empieza sin aceptar los términos y solo envía al marcarlos", async () => {
  const { container } = render(<SignupForm />);
  const checkbox = screen.getByRole("checkbox");
  expect(checkbox).not.toBeChecked();
  const password = "a".repeat(16);
  for (const [field, value] of Object.entries({
    name: "Ana", company: "Agencia", email: "alta@example.invalid", password, password2: password,
  })) {
    fireEvent.change(container.querySelector(`input[name="${field}"]`)!, { target: { value } });
  }
  const form = container.querySelector("form")!;
  fireEvent.submit(form);
  expect(await screen.findByText(COPY_VALIDACION.terminosRequeridos)).toBeVisible();
  expect(signup).not.toHaveBeenCalled();
  fireEvent.click(checkbox);
  fireEvent.submit(form);
  expect(await screen.findByText(/Listo! Te enviamos/)).toBeVisible();
  expect(signup).toHaveBeenCalledTimes(1);
});

it("SignupForm alterna visibilidad de contraseña con botón posicionado y saca enlaces legales del label", () => {
  const { container } = render(<SignupForm />);
  const pwd = container.querySelector("#signup-password")!;
  const toggle = screen.getByRole("button", { name: "Mostrar contraseña" });
  expect(pwd).toHaveAttribute("type", "password");
  expect(toggle.className).toContain("h-11 w-11");
  fireEvent.click(toggle);
  expect(pwd).toHaveAttribute("type", "text");
  expect(screen.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute("aria-pressed", "true");
  const label = container.querySelector('label[for="signup-accept-terms"]')!;
  expect(label.querySelectorAll("a")).toHaveLength(0);
  expect(screen.getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/legal/terminos");
  expect(screen.getByRole("link", { name: "Aviso de privacidad" })).toHaveAttribute("href", "/legal/privacidad");
});
