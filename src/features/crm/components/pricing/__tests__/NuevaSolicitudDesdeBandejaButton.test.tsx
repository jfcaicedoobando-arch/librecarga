import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { NuevaSolicitudDesdeBandejaButton } from "../NuevaSolicitudDesdeBandejaButton";

const resolverCliente = vi.fn(async (..._args: unknown[]) => "Acme Logística");
const oportunidad = {
  id: "op-1",
  nombre: "Embarque Q4",
  cliente_nombre: "Acme Logística",
  modo: "Marítimo",
  origen: "CNSHA",
  destino: "MXZLO",
};

vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveRole: "vendedor" }),
}));

vi.mock("@/features/crm/hooks/useOportunidades", () => ({
  useOportunidades: () => ({
    data: { data: [oportunidad] },
    isLoading: false,
  }),
}));

vi.mock("@/features/crm/services/pricing/pricingCrm", () => ({
  resolverClienteOportunidad: (...args: unknown[]) => resolverCliente(...args),
}));

vi.mock("../SolicitudPricingDialog", () => ({
  SolicitudPricingDialog: ({ oportunidadId, clienteNombre }: { oportunidadId: string; clienteNombre: string }) => (
    <div data-testid="solicitud-dialog">{oportunidadId} · {clienteNombre}</div>
  ),
}));

describe("NuevaSolicitudDesdeBandejaButton", () => {
  beforeEach(() => resolverCliente.mockClear());

  it("permite cancelar el selector y abrir SolicitudPricingDialog al elegir una oportunidad", async () => {
    render(
      <MemoryRouter>
        <NuevaSolicitudDesdeBandejaButton />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Nueva solicitud/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /Nueva solicitud/i }));
    fireEvent.click(screen.getByRole("button", { name: /Embarque Q4/i }));
    expect(await screen.findByTestId("solicitud-dialog")).toHaveTextContent("op-1 · Acme Logística");
    expect(resolverCliente).toHaveBeenCalledWith(oportunidad);
  });
});
