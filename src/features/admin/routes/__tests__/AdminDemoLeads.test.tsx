import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminDemoLeads from "../AdminDemoLeads";

const ui = vi.hoisted(() => ({ ok: vi.fn(), error: vi.fn(), descargar: vi.fn() }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: ui.ok, notifyError: ui.error }));
vi.mock("@/lib/downloadBlob", () => ({ descargarBlob: ui.descargar }));
vi.mock("@/features/admin/hooks", () => ({
  useDemoLeads: () => ({ data: Array.from({ length: 51 }, (_, i) => ({
    id: String(i), nombre: "Nombre " + i, empresa: "Empresa", email: "qa" + i + "@example.test",
    telefono_e164: "+525512345678", created_at: "2026-12-01T00:00:00Z",
  })) }),
}));
afterEach(() => vi.unstubAllGlobals());

it("distingue el total del bloque visible y avisa cuando no se pudo copiar", async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error("denegado")).mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<AdminDemoLeads />);
  expect(screen.queryByText("Nombre 50")).toBeNull();
  fireEvent.click(screen.getByText(/Cargar más contactos/));
  expect(screen.getByText("Nombre 50")).toBeVisible();
  fireEvent.click(screen.getByText("Exportar CSV"));
  expect(ui.descargar).toHaveBeenCalledTimes(1);
  const correo = screen.getByText("qa0@example.test");
  fireEvent.click(correo);
  await waitFor(() => expect(ui.error).toHaveBeenCalledTimes(1));
  expect(ui.error).toHaveBeenCalledWith(undefined, expect.objectContaining({ error: new Error("denegado") }));
  expect(ui.ok).not.toHaveBeenCalled();
  fireEvent.click(correo);
  await waitFor(() => expect(ui.ok).toHaveBeenCalledTimes(1));
});
