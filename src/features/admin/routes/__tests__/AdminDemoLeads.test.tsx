import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import AdminDemoLeads from "../AdminDemoLeads";

const ui = vi.hoisted(() => ({ ok: vi.fn(), error: vi.fn(), descargar: vi.fn(), mobile: false }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: ui.ok, notifyError: ui.error }));
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: ui.descargar }));
vi.mock("@/hooks/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/shared")>();
  return { ...actual, useIsMobile: () => ui.mobile };
});
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: () => ui.mobile }));
vi.mock("@/features/admin/hooks", () => ({
  useDemoLeads: () => ({ data: Array.from({ length: 51 }, (_, i) => ({
    id: String(i), nombre: "Nombre " + i, empresa: "Empresa", email: "qa" + i + "@example.test",
    telefono_e164: "+525512345678", created_at: "2026-12-01T00:00:00Z",
    referrer: i === 0 ? "https://referrer.example/landing-campaign-long-url" : null,
  })) }),
}));
afterEach(() => { ui.mobile = false; vi.unstubAllGlobals(); });

it("distingue el total del bloque visible y avisa cuando no se pudo copiar", async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error("denegado")).mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<MemoryRouter><AdminDemoLeads /></MemoryRouter>);
  expect(screen.queryByText("Nombre 50")).toBeNull();
  fireEvent.click(screen.getByText(/Cargar más contactos/));
  expect(screen.getByText("Nombre 50")).toBeVisible();
  expect(screen.getByText(/ref: https:\/\/referrer\.example/)).toBeVisible();
  fireEvent.click(screen.getByText("Exportar CSV"));
  expect(ui.descargar).toHaveBeenCalledTimes(1);
  const correo = screen.getByText("qa0@example.test");
  fireEvent.click(correo);
  await waitFor(() => expect(ui.error).toHaveBeenCalledTimes(1));
  expect(ui.error).toHaveBeenCalledWith(undefined, expect.objectContaining({ error: new Error("denegado") }));
  expect(ui.ok).not.toHaveBeenCalled();
  fireEvent.click(correo);
  await waitFor(() => expect(ui.ok).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getAllByRole("button", { name: /Copiar teléfono/i })[0]);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("+525512345678"));
});

it("renderiza tarjetas en móvil con botones de copiar y cargar más fuera del scroll", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  ui.mobile = true;
  render(<MemoryRouter><AdminDemoLeads /></MemoryRouter>);
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByText("Nombre 0")).toBeVisible();
  expect(screen.getByText("ref: https://referrer.example/landing-campaign-long-url")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Copiar email qa0@example.test" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("qa0@example.test"));
  fireEvent.click(screen.getAllByRole("button", { name: /Copiar teléfono/i })[0]);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("+525512345678"));
  fireEvent.click(screen.getByRole("button", { name: /Cargar más contactos/ }));
  expect(screen.getByText("Nombre 50")).toBeVisible();
});
