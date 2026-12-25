import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FacturaCxP } from "@/features/cxp/services";

const sesion = vi.hoisted(() => ({ organizationId: "org-1" }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => sesion }));
vi.mock("../CoberturaInvoice", () => ({
  CoberturaInvoice: ({ org, factura }: { org: string; factura: FacturaCxP }) => <p>Costo {org} {factura.id}</p>,
}));
vi.mock("../ExpedienteInvoice", () => ({
  ExpedienteInvoice: ({ editar }: { editar: boolean }) => <p>{editar ? "Capturar soporte" : "Consultar soporte"}</p>,
}));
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
  it("no muestra el expediente hasta confirmar la empresa y conserva la consulta de una cancelada", () => {
    const factura = { ...baseFactura, proveedor_origen: "Extranjero" as const };
    sesion.organizationId = "";
    try {
      const { rerender } = render(<DocumentosProveedorSection factura={factura} piloto canEdit />);
      expect(screen.getByText(/Comprobando la empresa activa/)).toBeTruthy();
      expect(screen.queryByText(/Costo/)).toBeNull();
      sesion.organizationId = "org-2";
      rerender(<DocumentosProveedorSection factura={factura} piloto canEdit />);
      expect(screen.getByText("Costo org-2 f1")).toBeTruthy();
      expect(screen.getByText("Capturar soporte")).toBeTruthy();
      rerender(<DocumentosProveedorSection factura={{ ...factura, estado: "Cancelada" }} piloto canEdit />);
      expect(screen.getByText("Consultar soporte")).toBeTruthy();
    } finally { sesion.organizationId = "org-1"; }
  });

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
