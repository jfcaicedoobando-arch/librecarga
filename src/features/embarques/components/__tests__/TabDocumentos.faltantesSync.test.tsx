import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TabDocumentos } from "../TabDocumentos";
import { sincronizarCheckDocumentosCierre } from "../../utils/cierreDocsSync";
import { calcularReglasNoAplica } from "../../utils/cierreCheckNoAplica";

vi.mock("@/features/embarques/hooks/useDocumentoColumns", () => ({
  useDocumentoColumns: () => [],
}));

vi.mock("../tabDocumentos/AgregarDocumentoDialog", () => ({
  AgregarDocumentoDialog: () => null,
}));

describe("TabDocumentos y Cierre — sincronización de documentos faltantes", () => {
  it("el filtro de faltantes no muestra cero confirmados si falló la verificación", () => {
    render(
      <MemoryRouter initialEntries={["/?focus=faltantes"]}>
        <TabDocumentos embarqueId="emb-1" documentos={[]} docsSinVerificar siguienteEstado="En Tránsito"
          canEdit uploadingDocId={null} downloadingDocId={null} onUpload={vi.fn()} onDownload={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Requisitos documentales sin verificar.")).toBeVisible();
    expect(screen.queryByText(/Sin documentos pendientes/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("docs-faltantes-checklist")).not.toBeInTheDocument();
  });

  it("muestra el checklist de documentos requeridos faltantes aunque la tabla esté vacía", () => {
    render(
      <MemoryRouter>
        <TabDocumentos
          embarqueId="emb-1"
          documentos={[]}
          docsFaltantes={["Bill of Lading (BL)", "Factura Comercial"]}
          siguienteEstado="En Tránsito"
          canEdit
          uploadingDocId={null}
          downloadingDocId={null}
          onUpload={vi.fn()}
          onDownload={vi.fn()}
        />
      </MemoryRouter>,
    );

    const checklist = screen.getByTestId("docs-faltantes-checklist");
    expect(checklist).toHaveTextContent("Documentos requeridos pendientes para avanzar a En Tránsito");
    expect(checklist).toHaveTextContent("Bill of Lading (BL)");
    expect(checklist).toHaveTextContent("Factura Comercial");
    expect(screen.queryByText(/Sin documentos registrados/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Agregar documento/i }));
  });

  it("sincroniza el check documental de Cierre con embarque_docs_faltantes sin marcarlo como no aplica", () => {
    const base = [{ regla: "docs_completos", ok: true, detalle: { faltantes: 0 } }];
    const synced = sincronizarCheckDocumentosCierre(base, ["BL", "Lista de Empaque"]);
    expect(synced[0].ok).toBe(false);
    expect(synced[0].detalle).toEqual({ faltantes: ["BL", "Lista de Empaque"] });

    const noAplica = calcularReglasNoAplica(synced, { sinRequisitosDocumentales: true });
    expect(noAplica.has("docs_completos")).toBe(false);
  });
});
