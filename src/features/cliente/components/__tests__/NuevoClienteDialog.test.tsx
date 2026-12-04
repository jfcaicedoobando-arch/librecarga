import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const controllerState = vi.hoisted(() => ({
  step: 1 as 1 | 2,
  isSaving: false,
  hayCambios: false,
  modoAlta: "csf" as "csf" | "manual",
  parsingCsf: false,
  csfFile: null as File | null,
  lecturaCsf: null as "manual" | "leida" | null,
  camposCsf: new Set<string>(),
  clienteCreado: null as { id: string } | null,
  form: {
    rfc: "",
    cp: "",
    regimen_fiscal: "",
    uso_cfdi_default: "",
    nombre: "",
    direccion: "",
    ciudad: "",
    estado: "",
    contacto: "",
    email: "",
    telefono: "",
  },
  documentos: [{ id: "csf", nombre: "CSF", requerido: true, file: null }],
  setModoAlta: vi.fn(),
  handleCsfUpload: vi.fn(),
  handleChange: vi.fn(),
  handleFileChange: vi.fn(),
  resetAndClose: vi.fn(),
}));

vi.mock("@/features/cliente/hooks", () => ({
  useNuevoClienteController: () => controllerState,
}));

vi.mock("@/features/cliente/components/NuevoClienteDialogAcciones", () => ({
  NuevoClienteFooter: ({ intentarCerrar }: { intentarCerrar: () => void }) => (
    <button type="button" onClick={intentarCerrar}>CerrarMock</button>
  ),
  NuevoClienteSalida: ({ open, onSalir }: { open: boolean; onSalir: () => void }) =>
    open ? (
      <div role="alertdialog">
        <span>Confirmar salida cliente</span>
        <button type="button" onClick={onSalir}>ConfirmarSalir</button>
      </div>
    ) : null,
}));

vi.mock("@/components/shared/DocumentChecklist", () => ({
  default: ({ descripcion }: { descripcion?: string }) => (
    <div data-testid="doc-checklist">{descripcion}</div>
  ),
}));

import NuevoClienteDialog from "@/features/cliente/components/NuevoClienteDialog";

describe("NuevoClienteDialog", () => {
  beforeEach(() => {
    controllerState.step = 1;
    controllerState.isSaving = false;
    controllerState.hayCambios = false;
    controllerState.modoAlta = "csf";
    controllerState.csfFile = null;
    controllerState.lecturaCsf = null;
    controllerState.clienteCreado = null;
    controllerState.resetAndClose.mockReset();
    controllerState.handleCsfUpload.mockReset();
  });

  it("NuevoClienteDialog cierra directo si no hay cambios y abre confirmación si hay cambios sin guardar", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<NuevoClienteDialog open={true} onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "CerrarMock" }));
    expect(controllerState.resetAndClose).toHaveBeenCalledTimes(1);

    controllerState.resetAndClose.mockReset();
    controllerState.hayCambios = true;
    rerender(<NuevoClienteDialog open={true} onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "CerrarMock" }));
    expect(controllerState.resetAndClose).not.toHaveBeenCalled();
    expect(screen.getByText("Confirmar salida cliente")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ConfirmarSalir", hidden: true }));
    expect(controllerState.resetAndClose).toHaveBeenCalledTimes(1);
  });

  it("NuevoClienteDialog bloquea cierre mientras isSaving es true y muestra avisos de lectura CSF", () => {
    controllerState.isSaving = true;
    controllerState.lecturaCsf = "leida";
    controllerState.csfFile = new File(["pdf"], "constancia.pdf", { type: "application/pdf" });

    render(<NuevoClienteDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText("CSF adjunta")).toBeInTheDocument();
    expect(screen.getAllByText("constancia.pdf").length).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveTextContent("Datos extraídos. Revisa los campos antes de continuar.");

    fireEvent.click(screen.getByRole("button", { name: "CerrarMock" }));
    expect(controllerState.resetAndClose).not.toHaveBeenCalled();
  });

  it("NuevoClienteDialog en paso 2 adapta la descripción documental según clienteCreado y csfFile", () => {
    controllerState.step = 2;
    const { rerender } = render(<NuevoClienteDialog open={true} onOpenChange={vi.fn()} />);
    expect(screen.getByTestId("doc-checklist")).toHaveTextContent("Adjunta la CSF en PDF.");

    controllerState.csfFile = new File(["pdf"], "csf.pdf", { type: "application/pdf" });
    rerender(<NuevoClienteDialog open={true} onOpenChange={vi.fn()} />);
    expect(screen.getByTestId("doc-checklist")).toHaveTextContent("Tu CSF ya está adjunta.");

    controllerState.clienteCreado = { id: "cli-99" };
    rerender(<NuevoClienteDialog open={true} onOpenChange={vi.fn()} />);
    expect(screen.getByTestId("doc-checklist")).toHaveTextContent("El cliente ya se creó.");
  });
});
