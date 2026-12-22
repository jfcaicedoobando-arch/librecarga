import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { ExpedienteInvoice } from "../ExpedienteInvoice";

vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));
import { notifyError } from "@/lib/ui/appFeedback";
const { rpc } = vi.hoisted(() => {
  vi.stubEnv("VITE_CONCILIACION_2027", "true");
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:58431");
  return { rpc: vi.fn().mockResolvedValue({ data: { id: 1, pais: "CHN" } }) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

it("lee el expediente anterior y guarda una nueva versión", async () => {
  rpc.mockClear();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ExpedienteInvoice id="invoice" editar />
    </QueryClientProvider>,
  );
  expect(await screen.findByLabelText("País del emisor")).toHaveValue("CHN");
  fireEvent.change(screen.getByLabelText(/Fin efectivo/), { target: { value: "2027-01-02" } });
  fireEvent.submit(screen.getByText("Guardar versión").closest("form")!);
  await screen.findByText("Versión guardada.");
  expect(rpc.mock.calls[1][1].p_datos.fin_servicio).toBe("2027-01-02");
  rpc.mockRejectedValueOnce(new Error("LC_CXP_PERMISO"));
  fireEvent.submit(screen.getByText("Guardar versión").closest("form")!);
  await waitFor(() => expect(notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({
    title: "No se pudo guardar el expediente de la invoice",
  })));
});
