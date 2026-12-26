import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FaltantesHint } from "@/components/shared/FaltantesHint";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { DocumentPreviewDialog } from "@/components/shared/dialogs/DocumentPreviewDialog";
import { ErrorBoundaryFallback } from "@/components/shared/errorBoundary/ErrorBoundaryFallback";
import { DocumentoStatusStepper } from "@/components/shared/documento/DocumentoStatusStepper";
import { AvisoAccionable } from "@/components/shared/states/AvisoAccionable";
import { ColumnVisibilityMenu } from "@/components/shared/ColumnVisibilityMenu";
import { HeredadoBadge } from "@/components/shared/HeredadoBadge";
import { DestinatariosPicker } from "@/components/shared/emails/DestinatariosPicker";
import { EmailChipsField } from "@/components/shared/emails/EmailChipsField";
import DocumentChecklist from "@/components/shared/DocumentChecklist";
import { OnboardingForm } from "@/features/onboarding/components/OnboardingForm";
import PortalFacturaConceptosTable from "@/features/portal/components/factura/PortalFacturaConceptosTable";
import { FileText } from "lucide-react";

describe("Ronda 2 — contraste, dvh, footer y text-overline", () => {
  it("FaltantesHint usa text-warning con contraste legible", () => {
    render(<FaltantesHint items={["Cliente", "Fecha"]} />);
    const hint = screen.getByRole("status");
    expect(hint.className).toContain("text-warning");
    expect(hint.className).not.toContain("text-warning-foreground/90");
  });

  it("FormDialogShell mantiene padding vertical simétrico en footer", () => {
    render(
      <FormDialogShell open onOpenChange={() => {}} icon={FileText} title="Prueba" footer={<button type="button">Ok</button>}>
        <div>Cuerpo</div>
      </FormDialogShell>,
    );
    const footer = screen.getByRole("button", { name: "Ok" }).parentElement;
    expect(footer?.className).toContain("pt-3");
    expect(footer?.className).toContain("pb-[max(env(safe-area-inset-bottom),0.75rem)]");
  });

  it("DocumentPreviewDialog usa h-[70dvh] y footer con safe-area", () => {
    render(<DocumentPreviewDialog open onOpenChange={() => {}} title="Doc.pdf" url="https://example.com/a.pdf" />);
    expect(screen.getByTitle("Doc.pdf").className).toContain("h-[70dvh]");
    const footer = screen.getAllByRole("button", { name: "Cerrar" })[0].parentElement;
    expect(footer?.className).toContain("pb-[max(env(safe-area-inset-bottom),0.75rem)]");
  });

  it("ErrorBoundaryFallback usa min-h-[50dvh] y text-section", () => {
    const { container } = render(
      <ErrorBoundaryFallback error={new Error("x")} eventId={null} componentStack={null} timestamp={null} onReset={() => {}} onReport={() => {}} onCopyDetails={() => {}} />,
    );
    expect(container.firstElementChild?.className).toContain("min-h-[50dvh]");
    expect(screen.getByRole("heading", { name: "Algo salió mal" }).className).toContain("text-section");
  });

  it("PortalFacturaConceptosTable y OnboardingForm usan tokens estándar", () => {
    render(<PortalFacturaConceptosTable snapshot={{ conceptos: [] }} moneda="MXN" pdfDisponible={false} />);
    expect(screen.getByText("Desglose").className).not.toContain("text-lg");
    render(
      <OnboardingForm
        rfc="" onRfcChange={() => {}} direccion="" onDireccionChange={() => {}} moneda="MXN" onMonedaChange={() => {}}
        error={null} submitting={false} onSubmit={vi.fn()} onSkip={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Guardar y continuar" }).className).not.toContain("min-h-11");
  });

  it("componentes shared usan text-overline sin uppercase crudo", () => {
    const r = render(
      <>
        <DocumentoStatusStepper resumen={{ terminal: true, etiquetaTerminal: "Cancelada", pasos: [], pasosOmitidos: [], indiceActual: 0 }} />
        <AvisoAccionable titulo="Aviso" descripcion="Detalle" pasos={["Paso 1"]} />
        <HeredadoBadge origen="COT-1" />
        <DestinatariosPicker contactos={[{ id: "c1", nombre: "Ana", contacto: "Ana", email: "a@x.mx", tipo: "principal" }]} loadingContactos={false} seleccionados={{}} onToggle={() => {}} />
        <EmailChipsField id="cc" chips={[{ email: "b@x.mx", tag: "CC" }]} onAdd={() => {}} onRemove={() => {}} />
        <DocumentChecklist documentos={[{ nombre: "BL", adjuntado: false, requerido: false }]} onFileChange={() => {}} />
        <ColumnVisibilityMenu options={[{ id: "a", label: "Col A" }]} visibility={{}} onToggle={() => {}} onReset={() => {}} isCustom={false} />
      </>,
    );
    expect(r.getByText("Cancelada").className).toContain("text-overline");
    expect(r.getByText("Qué puedes hacer").className).toContain("text-overline");
    expect(r.getByText("Heredado").className).toContain("text-overline");
    expect(r.getByText("Contactos del cliente").className).toContain("text-overline");
    expect(r.getByText("CC").className).toContain("text-overline");
    expect(r.getByText("Opcional").className).toContain("text-overline");
    expect(r.container.querySelectorAll(".uppercase").length).toBe(0);
  });
});
