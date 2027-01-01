/**
 * @vitest-environment jsdom
 *
 * v13.821.6 (P1-2): el botón "Cancelar NC" debe deshabilitarse mientras
 * `cancellation_status` está en `pending`/`verifying` (el SAT sigue
 * verificando y una segunda cancelación es insegura).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";

// v13.823.26: `ResponsiveDataTable` usa `useNavigate`, así que el render de
// prueba necesita un Router.
const render = (ui: ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
import { FacturaNotasCreditoTable, type NotaCreditoRow } from "../FacturaNotasCreditoTable";

function baseNota(overrides: Partial<NotaCreditoRow> = {}): NotaCreditoRow {
  return {
    id: "nc-1",
    folio: "A1",
    serie: "A",
    folio_fiscal: 1,
    fecha_emision: "2024-01-01",
    motivo: "01",
    estado: "Timbrada",
    monto: 100,
    moneda: "MXN",
    pdf_url: null,
    xml_url: null,
    ambiente: "live",
    cancellation_status: null,
    ...overrides,
  };
}

const mobile = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/shared", () => ({ useIsMobile: mobile }));
vi.mock("@/features/facturacion/components/DialogPreviewCfdiPdf", () => ({
  DialogPreviewCfdiPdf: ({ open, title, notaCreditoId, onOpenChange }: {
    open: boolean; title: string; notaCreditoId?: string; onOpenChange: (open: boolean) => void;
  }) => open && <button onClick={() => onOpenChange(false)}>{title} {notaCreditoId}</button>,
}));

describe.each(["escritorio", "móvil"])("FacturaNotasCreditoTable en %s", (vista) => {
  function mostrar(nota: Partial<NotaCreditoRow>, opciones: {
    canEdit?: boolean; soloLectura?: boolean; uuidFacturaOriginal?: string | null; timbrando?: boolean;
  } = {}) {
    mobile.mockReturnValue(vista === "móvil");
    const eventos = { onTimbrar: vi.fn(), onEmail: vi.fn(), onCancelar: vi.fn(), onVinculos: vi.fn() };
    render(
      <FacturaNotasCreditoTable
        notas={[baseNota(nota)]} canEdit uuidFacturaOriginal="uuid-orig" timbrando={false}
        {...opciones} {...eventos}
      />,
    );
    return eventos;
  }

  it.each(["Timbrada", "Aplicada"] as const)("permite revisar los vínculos de la nota %s", (estado) => {
    const { onVinculos } = mostrar({ estado });
    fireEvent.click(screen.getByRole("button", { name: "Revisar vínculos de conceptos" }));
    expect(onVinculos).toHaveBeenCalledWith("nc-1");
  });

  it("permite cancelar y reenviar la nota timbrada sin cancelación en curso", () => {
    const { onCancelar, onEmail } = mostrar({ folio: "previo", folio_fiscal: 0 });
    const cancelar = screen.getByRole("button", { name: "Cancelar NC" });
    expect(cancelar).toBeEnabled();
    fireEvent.click(cancelar);
    fireEvent.click(screen.getByRole("button", { name: "Reenviar por email" }));
    expect(onCancelar).toHaveBeenCalledWith("nc-1");
    expect(onEmail).toHaveBeenCalledWith("nc-1");
    expect(screen.getByText("A0")).toBeInTheDocument();
  });

  it.each(["pending", "verifying", "VERIFYING"])("bloquea una segunda cancelación en %s", (status) => {
    const { onCancelar } = mostrar({ cancellation_status: status });
    expect(screen.queryByRole("button", { name: "Revisar vínculos de conceptos" })).toBeNull();
    const cancelar = screen.getByRole("button", { name: "Cancelar NC" });
    expect(cancelar).toBeDisabled();
    expect(cancelar.parentElement).toHaveAttribute("tabindex", "0");
    fireEvent.click(cancelar);
    expect(onCancelar).not.toHaveBeenCalled();
  });

  it.each(["Timbrada", "Aplicada"] as const)("mantiene vista previa y descargas de %s en solo lectura", (estado) => {
    mostrar({ estado, folio_fiscal: null, serie: null, folio: "NC-29" }, { canEdit: false, soloLectura: true });
    expect(screen.queryByRole("button", { name: "Revisar vínculos de conceptos" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancelar NC" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reenviar por email" })).toBeNull();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Descargar XML" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Previsualizar PDF" }));
    fireEvent.click(screen.getByRole("button", { name: "Nota de crédito NC-29 nc-1" }));
    expect(screen.queryByText("Nota de crédito NC-29 nc-1")).toBeNull();
  });

  it("requiere UUID de la factura para timbrar y oculta el folio provisional", () => {
    mostrar({ estado: "Borrador", folio: "BORRADOR-42" }, { uuidFacturaOriginal: null });
    expect(screen.queryByText("BORRADOR-42")).toBeNull();
    expect(screen.queryByRole("button", { name: "Timbrar" })).toBeNull();
  });

  it("sólo timbra el borrador solicitado", () => {
    const { onTimbrar } = mostrar({ estado: "Borrador", folio: "BORRADOR-77" });
    fireEvent.click(screen.getByRole("button", { name: "Timbrar" }));
    expect(onTimbrar).toHaveBeenCalledWith("nc-1");
  });
});
