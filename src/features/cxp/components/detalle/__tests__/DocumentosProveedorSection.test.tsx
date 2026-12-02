import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FacturaCxP } from "@/features/cxp/services";

vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: "org-1" }) }));
vi.mock("@/features/cxp/hooks/useAdjuntoFacturaProveedor", () => ({
  useAdjuntarArchivoCfdiFactura: () => ({ mutate: vi.fn(), isPending: false }),
  useQuitarArchivoCfdiFactura: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/cxp/hooks/useEntranteDeFactura", () => ({
  useEntranteDeFactura: () => ({ data: null, isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
}));

import { DocumentosProveedorSection } from "../DocumentosProveedorSection";

const baseFactura = {
  id: "f1",
  proveedor_origen: "Nacional",
  uuid_fiscal: null,
  estado: "Vigente",
  archivo_pdf_url: null,
  archivo_xml_url: null,
} as unknown as FacturaCxP;

describe("DocumentosProveedorSection", () => {
  it("oculta la tarjeta Documentos del CFDI para proveedores extranjeros sin UUID", () => {
    const { container } = render(
      <DocumentosProveedorSection factura={{ ...baseFactura, proveedor_origen: "Extranjero", uuid_fiscal: null }} />,
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByText("Documentos del CFDI")).toBeNull();
  });

  it("muestra Documentos del CFDI para proveedores nacionales", () => {
    render(<DocumentosProveedorSection factura={baseFactura} />);
    expect(screen.getByText("Documentos del CFDI")).toBeTruthy();
  });

  it("muestra Documentos del CFDI para proveedores extranjeros si tienen UUID", () => {
    render(
      <DocumentosProveedorSection factura={{ ...baseFactura, proveedor_origen: "Extranjero", uuid_fiscal: "UUID-1" }} />,
    );
    expect(screen.getByText("Documentos del CFDI")).toBeTruthy();
  });
});
