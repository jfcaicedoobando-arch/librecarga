import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const insertProveedor = vi.fn();
vi.mock("@/features/proveedor/services/proveedoresCrud", () => ({
  insertProveedor: (...args: unknown[]) => insertProveedor(...args),
}));
vi.mock("@/hooks/shared/useOrgActiva", () => ({
  useOrgActiva: () => ({ organizationId: "org-1" }),
}));

import { AltaRapidaProveedorAgente } from "../AltaRapidaProveedorAgente";

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("AltaRapidaProveedorAgente", () => {
  beforeEach(() => {
    insertProveedor.mockReset();
    insertProveedor.mockResolvedValue({ id: "prov-new", nombre: "COSCO", pais: "China" });
  });

  it("crea un proveedor tipo Agente de Carga inline y lo selecciona", async () => {
    const onCreado = vi.fn();
    render(<AltaRapidaProveedorAgente onCreado={onCreado} />, { wrapper });

    fireEvent.click(screen.getByRole("button", { name: /Alta rápida de proveedor/i }));
    fireEvent.change(screen.getByLabelText(/Nombre/i), { target: { value: "COSCO" } });
    fireEvent.change(screen.getByLabelText(/País/i), { target: { value: "China" } });
    fireEvent.click(screen.getByRole("button", { name: /Crear proveedor/i }));

    await waitFor(() => expect(insertProveedor).toHaveBeenCalledWith({
      nombre: "COSCO",
      tipo: "Agente de Carga",
      pais: "China",
      origen_proveedor: "Extranjero",
      organization_id: "org-1",
    }));
    await waitFor(() => expect(onCreado).toHaveBeenCalledWith({
      id: "prov-new",
      nombre: "COSCO",
      pais: "China",
    }));
  });
});
