import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SeguimientoAuditoria } from "../SeguimientoAuditoria";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({
    userId: usuario, organizationId: org, generation: 1, isCurrent: () => true, assertCurrent: () => {},
  }),
}));

const org = "11111111-1111-4111-8111-111111111111";
const usuario = "22222222-2222-4222-8222-222222222222";
const embarque = "33333333-3333-4333-8333-333333333333";
const revision = "44444444-4444-4444-8444-444444444444";
const pendiente = { estado: "pendiente", motivo: null, revision: null };

beforeEach(() => { rpc.mockReset().mockResolvedValue({ data: pendiente }); });

async function actualizar() {
  const client = new QueryClient();
  render(<QueryClientProvider client={client}>
    <SeguimientoAuditoria embarque={embarque} />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Actualizar seguimiento" }));
  fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "retenido_legal" } });
  const boton = screen.getByRole("button", { name: "Guardar seguimiento" });
  expect(boton).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo del cambio"), { target: { value: "Incidencia por revisar" } });
  expect(boton).toBeEnabled();
  return boton;
}

it("registra el bloqueo con su revisión y refleja la respuesta del ERP", async () => {
  rpc.mockResolvedValueOnce({ data: pendiente }).mockResolvedValueOnce({
    data: { estado: "retenido_legal", motivo: "Incidencia por revisar", revision },
  });
  fireEvent.click(await actualizar());
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Retenido por asunto legal"));
  expect(rpc).toHaveBeenLastCalledWith("seguimiento_auditoria_embarque", {
    p_embarque: embarque, p_estado: "retenido_legal", p_motivo: "Incidencia por revisar", p_revision: null,
  });
});

it("conserva la revisión visible y bloquea el reintento si se actualiza en otra sesión", async () => {
  rpc.mockResolvedValueOnce({ data: { ...pendiente, revision } })
    .mockResolvedValueOnce({ error: { code: "40001" } });
  fireEvent.click(await actualizar());
  expect(await screen.findByText(/alguien actualizó el seguimiento/i)).toBeVisible();
  expect(screen.getByRole("button", { name: "Guardar seguimiento" })).toBeDisabled();
  expect(rpc).toHaveBeenNthCalledWith(2, "seguimiento_auditoria_embarque", expect.objectContaining({
    p_revision: revision,
  }));
});
