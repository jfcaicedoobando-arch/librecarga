import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { DocumentoProveedor } from "@/features/proveedor/domain/documentosProveedor";

const h = vi.hoisted(() => ({
  useProveedorDocumentos: vi.fn(),
  eliminarMutate: vi.fn(),
  urlDocumentoProveedor: vi.fn(async (_archivo: string) => "https://files.test/csf.pdf"),
  isMobile: false,
}));
vi.mock("@/hooks/shared", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/hooks/shared")>();
  return { ...mod, useIsMobile: () => h.isMobile };
});
vi.mock("@/features/proveedor/hooks/useProveedorDocumentos", () => ({
  useProveedorDocumentos: h.useProveedorDocumentos,
  useEliminarDocumentoProveedor: () => ({ mutateAsync: h.eliminarMutate, isPending: false }),
  useSubirDocumentoProveedor: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/features/proveedor/services/proveedorDocumentos", () => ({
  urlDocumentoProveedor: (archivo: string) => h.urlDocumentoProveedor(archivo),
}));

import { ProveedorDocumentosTab } from "@/features/proveedor/components/ProveedorDocumentosTab";

const doc: DocumentoProveedor = {
  id: "d1",
  proveedor_id: "p1",
  tipo: "Constancia de situación fiscal",
  nombre: "csf.pdf",
  archivo: "proveedores/p1/csf.pdf",
  mime_type: "application/pdf",
  tamano_bytes: 2048,
  fecha_documento: "2026-01-10",
  fecha_vencimiento: null,
  notas: null,
  created_at: "2026-01-10T10:00:00Z",
};

function renderTab() {
  return render(
    <MemoryRouter>
      <ProveedorDocumentosTab
        proveedorId="p1"
        organizationId="o1"
        esNacional
        canEdit
      />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  h.useProveedorDocumentos.mockReset();
  h.urlDocumentoProveedor.mockClear();
  h.isMobile = false;
});

describe("ProveedorDocumentosTab", () => {
  it("muestra el documento cargado", () => {
    h.useProveedorDocumentos.mockReturnValue({
      data: [doc],
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
      isFetching: false,
    });
    renderTab();
    expect(screen.getByText("csf.pdf")).toBeInTheDocument();
  });

  it("en móvil renderiza tarjeta y permite descargar y abrir confirmación de borrado", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    h.isMobile = true;
    h.useProveedorDocumentos.mockReturnValue({
      data: [doc],
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
      isFetching: false,
    });
    renderTab();
    expect(screen.getByText("csf.pdf")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Descargar csf.pdf" }));
    await waitFor(() => expect(h.urlDocumentoProveedor).toHaveBeenCalledWith(doc.archivo));
    expect(openSpy).toHaveBeenCalledWith("https://files.test/csf.pdf", "_blank", "noopener,noreferrer");
    fireEvent.click(screen.getByRole("button", { name: "Eliminar csf.pdf" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("csf.pdf");
    openSpy.mockRestore();
  });

  it("un error de carga NO se muestra como expediente vacío", () => {
    const refetch = vi.fn();
    h.useProveedorDocumentos.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error("permiso denegado"),
      refetch,
      isFetching: false,
    });
    renderTab();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(/permiso denegado/)).toBeInTheDocument();
    expect(screen.queryByText(/Sin documentos/i)).not.toBeInTheDocument();
  });
});
