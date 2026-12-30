import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import { syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";

const mocks = vi.hoisted(() => ({
  fetchPdf: vi.fn(),
  downloadPdf: vi.fn(),
  createPdf: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock("@/features/facturacion/services/descargarCfdiFacturapi", () => ({
  fetchCfdiFacturapi: mocks.fetchPdf,
  descargarCfdiFacturapi: mocks.downloadPdf,
}));
vi.mock("@/lib/pdf/blobPdfUrl", () => ({ crearUrlPdf: mocks.createPdf }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: mocks.notifyError }));
vi.mock("@/components/shared/PdfObjectViewer", () => ({ PdfObjectViewer: () => <div>PDF viewer</div> }));
vi.mock("../VistaPreviaRep", () => ({ VistaPreviaRep: () => <div>PDF del REP</div> }));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ children, footer, busy }: { children: ReactNode; footer: ReactNode; busy?: boolean }) => (
    <div role="dialog" aria-busy={busy ? "true" : "false"}>
      {children}
      {footer}
    </div>
  ),
}));

import { DialogPreviewCfdiPdf } from "../DialogPreviewCfdiPdf";

beforeEach(() => {
  vi.clearAllMocks();
  setAuthSnapshot({ userId: "u1", email: null, organizationId: null, organizationName: null, role: "super_admin", effectiveRole: "super_admin" });
  syncActiveOrganizationScope({ userId: "u1", organizationId: "org1" });
  mocks.fetchPdf.mockResolvedValue({ blob: new Blob(["pdf"]), filename: "doc.pdf" });
  mocks.createPdf.mockReturnValue("blob:pdf-1");
});

describe("DialogPreviewCfdiPdf descarga y busy", () => {
  it("previsualiza y descarga el mismo UUID aunque se abra otro REP del cobro", async () => {
    const props = { open: true, onOpenChange: vi.fn(), pagoId: "p1", title: "REP" };
    const { rerender } = render(<DialogPreviewCfdiPdf {...props} uuidRep="original" />);
    expect(await screen.findByText("PDF del REP")).toBeVisible();
    expect(mocks.fetchPdf).toHaveBeenCalledWith({ tipo: "pdf", pagoId: "p1", uuidRep: "original" });
    rerender(<DialogPreviewCfdiPdf {...props} uuidRep="sustituto" />);
    expect(await screen.findByText("PDF del REP")).toBeVisible();
    expect(mocks.fetchPdf).toHaveBeenLastCalledWith({ tipo: "pdf", pagoId: "p1", uuidRep: "sustituto" });
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "false"));
    expect(mocks.downloadPdf).toHaveBeenCalledExactlyOnceWith({ tipo: "pdf", pagoId: "p1", uuidRep: "sustituto" });
  });

  it("DialogPreviewCfdiPdf marca busy y deshabilita acciones mientras descarga y recupera tras completar", async () => {
    let resolveDownload!: () => void;
    mocks.downloadPdf.mockReturnValueOnce(new Promise<void>((resolve) => { resolveDownload = resolve; }));

    render(<DialogPreviewCfdiPdf open onOpenChange={vi.fn()} facturaId="f-1" title="Factura F-1" />);
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "false"));

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Descargando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeDisabled();

    await act(async () => { resolveDownload(); });
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "false"));
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cerrar" })).toBeEnabled();
  });

  it("DialogPreviewCfdiPdf notifica error de descarga y limpia el estado downloading", async () => {
    mocks.downloadPdf.mockRejectedValueOnce(new Error("fallo red"));

    render(<DialogPreviewCfdiPdf open onOpenChange={vi.fn()} facturaId="f-2" title="Factura F-2" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "false");
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeEnabled();
  });

  it("DialogPreviewCfdiPdf cierra el diálogo al pulsar Cerrar cuando no descarga", async () => {
    const onOpenChange = vi.fn();
    render(<DialogPreviewCfdiPdf open onOpenChange={onOpenChange} facturaId="f-3" title="Factura F-3" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Cerrar" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
