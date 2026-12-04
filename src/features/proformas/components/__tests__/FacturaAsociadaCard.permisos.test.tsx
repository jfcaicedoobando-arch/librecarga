import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { AppRole } from "@/types/appRole";
import type { ProformaDetalleFull } from "@/features/proformas/services";

const mockRole = vi.hoisted(() => ({ current: "contador" as AppRole }));
vi.mock("@/hooks/shared", () => ({ usePermissions: () => ({ role: mockRole.current }) }));
vi.mock("@/features/facturacion/components/FacturaDownloadButton", () => ({
  FacturaDownloadButton: () => null,
}));

import { FacturaAsociadaCard } from "../ProformaDetalleCards";

const factura: ProformaDetalleFull["facturas_asociadas"][number] = {
  id: "fac-1",
  numero: "F-0001",
  estado: "Emitida",
  moneda: "MXN",
  total: 1160,
  fecha_emision: "2026-10-01",
  uuid_fiscal: null,
  factura_pdf_url: null,
  factura_xml_url: null,
};

describe("FacturaAsociadaCard · permisos de enlace a /facturacion/:id", () => {
  it("oculta el enlace 'Ver factura' para coordinador_logistico", () => {
    mockRole.current = "coordinador_logistico";
    render(
      <MemoryRouter>
        <FacturaAsociadaCard facturas={[factura]} />
      </MemoryRouter>,
    );
    expect(screen.getByText("F-0001")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ver factura/i })).not.toBeInTheDocument();
  });

  it("muestra el enlace 'Ver factura' para contador", () => {
    mockRole.current = "contador";
    render(
      <MemoryRouter>
        <FacturaAsociadaCard facturas={[factura]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /Ver factura/i })).toHaveAttribute("href", "/facturacion/fac-1");
  });
});
