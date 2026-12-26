import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FacturapiConfirmLiveDialog } from "../FacturapiConfirmLiveDialog";
import { PasoApiKeys } from "../wizard/PasoApiKeys";
import { PerfilFiscalDatos } from "../PerfilFiscalDatos";

vi.mock("@/features/configuracion/hooks/useFacturapiCredenciales", () => ({
  useSetFacturapiApiKey: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useClearFacturapiApiKey: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("Ronda7 configuración UI", () => {
  it("FacturapiConfirmLiveDialog muestra Alert destructivo cuando falta el CSD", () => {
    render(
      <FacturapiConfirmLiveDialog
        open
        onOpenChange={vi.fn()}
        csdCargado={false}
        isPending={false}
        onConfirm={vi.fn()}
      />,
    );
    const alerta = screen.getByRole("alert");
    expect(alerta).toHaveTextContent("el CSD aún no está marcado como cargado en FacturApi");
  });

  it("PasoApiKeys marca ambiente activo con text-label y atributos seguros en inputs", () => {
    render(<PasoApiKeys orgId="org-r7" ambiente="sandbox" sandboxLast4={null} liveLast4="1234" />);
    expect(screen.getByText("ambiente activo")).toHaveClass("text-label");
    const sandboxInput = screen.getByLabelText("API key — Sandbox");
    expect(sandboxInput).toHaveAttribute("name", "facturapi_api_key_sandbox");
    expect(sandboxInput).toHaveAttribute("autocomplete", "off");
    expect(sandboxInput).toHaveAttribute("spellcheck", "false");
  });

  it("PerfilFiscalDatos muestra RFC en fuente monoespaciada", () => {
    render(
      <PerfilFiscalDatos
        perfil={{
          id: "p1",
          organization_id: "org-r7",
          ambiente: "sandbox",
          facturapi_org_id: "fa-org-1",
          version: 1,
          rfc: "GODE561231GR8",
          razon_social: "Emisor R7",
          tipo_persona: "moral",
          regimen_fiscal: "601",
          codigo_postal: "01000",
          origen: "facturapi",
          sincronizado_at: "2026-11-13T12:00:00Z",
          confirmado_at: null,
          vigente_desde: null,
        }}
      />,
    );
    expect(screen.getByText("GODE561231GR8")).toHaveClass("font-mono");
    expect(screen.getByText("Emisor R7")).not.toHaveClass("font-mono");
  });
});
