import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { PartidaEstadoCuenta } from "@/features/proveedor/domain/estadoCuentaProveedor";

vi.mock("@/hooks/shared", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/hooks/shared")>();
  return { ...mod, useIsMobile: () => true };
});

import { ProveedorOperacionesTable } from "../ProveedorOperacionesTable";

const partida: PartidaEstadoCuenta = {
  concepto_costo_id: "cc-1",
  embarque_id: "emb-1",
  expediente: "EXP-2026-01",
  cliente_nombre: "acme mexico",
  concepto: "Flete marítimo",
  comprometido: 1000,
  moneda: "USD",
  estado_liquidacion: "pendiente",
  fecha_vencimiento: "2026-12-31",
  created_at: "2026-11-01T00:00:00Z",
  facturado: 400,
  pagado: 0,
  por_facturar: 600,
  facturas: [],
  estado_conciliacion: "Facturado parcial",
};

describe("ProveedorOperacionesTable (vista móvil)", () => {
  it("renderiza la tarjeta móvil con montos conciliados y enlace al embarque", () => {
    render(
      <MemoryRouter>
        <ProveedorOperacionesTable partidas={[partida]} />
      </MemoryRouter>,
    );

    expect(screen.getByText("EXP-2026-01")).toBeInTheDocument();
    expect(screen.getByText("Flete marítimo")).toBeInTheDocument();
    expect(screen.getByText(/Acme Mexico/i)).toBeInTheDocument();
    expect(screen.getByText(/Por facturar:/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver embarque EXP-2026-01/i })).toHaveAttribute(
      "href",
      "/embarques/emb-1",
    );
  });

  it("filtra partidas por facturar y muestra el estado vacío cuando no hay coincidencias", () => {
    render(
      <MemoryRouter>
        <ProveedorOperacionesTable
          partidas={[{ ...partida, facturado: 1000, por_facturar: 0, estado_conciliacion: "Facturado" }]}
          filtro="por_facturar"
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Sin partidas por facturar")).toBeInTheDocument();
  });
});
