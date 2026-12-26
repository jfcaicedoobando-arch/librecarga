import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { formatTipoCambio } from "@/lib/formatters";
import { PortalFacturacionPendienteCard } from "../dashboard/PortalFacturacionPendienteCard";
import PortalFacturaResumenCard from "../factura/PortalFacturaResumenCard";
import { PortalFacturaNotasCreditoLista } from "../factura/PortalFacturaNotasCreditoLista";
import { EditarContactoDialog } from "../perfil/EditarContactoDialog";

const hookState = vi.hoisted(() => ({ isPending: false, mutateAsync: vi.fn(), forceNullClose: false }));
vi.mock("@/features/portal/hooks", () => ({
  useActualizarContactoPortal: () => hookState,
}));
vi.mock("@/components/shared/formDialogCloseContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/shared/formDialogCloseContext")>();
  return {
    ...actual,
    useFormDialogCerrar: () => {
      const cerrar = actual.useFormDialogCerrar();
      return hookState.forceNullClose ? null : cerrar;
    },
  };
});
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));

describe("Ronda 7 · Portales", () => {
  it("PortalFacturacionPendienteCard usa Alert destructive con pluralización exacta", () => {
    const { rerender } = render(
      <MemoryRouter>
        <PortalFacturacionPendienteCard montos={{ mxn: 1000, usd: 0, eur: 0 }} total={1} vencidas={1} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("1 vencida");
    expect(screen.getByRole("alert")).not.toHaveTextContent("(s)");
    rerender(
      <MemoryRouter>
        <PortalFacturacionPendienteCard montos={{ mxn: 2000, usd: 0, eur: 0 }} total={2} vencidas={2} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("2 vencidas");
  });

  it("PortalFacturaResumenCard formatea tipo_cambio con formatTipoCambio y tabular-nums", () => {
    render(
      <PortalFacturaResumenCard
        factura={{
          cliente_nombre: "Cliente SA",
          expediente: "EXP-1",
          fecha_emision: "2026-10-01",
          fecha_vencimiento: "2026-10-30",
          moneda: "USD",
          tipo_cambio: 18.2345,
          referencia_bl: null,
          notas: null,
          subtotal: 100,
          iva: 16,
          total: 116,
        }}
      />,
    );
    const tc = screen.getByText(formatTipoCambio(18.2345));
    expect(tc).toHaveClass("tabular-nums");
  });

  it("PortalFacturaNotasCreditoLista renderiza el folio con font-mono", () => {
    render(
      <PortalFacturaNotasCreditoLista
        notasCredito={[{ id: "nc1", folio: "NC-0042", fecha_emision: "2026-10-02", monto: 500, moneda: "MXN" }]}
      />,
    );
    expect(screen.getByText("NC-0042")).toHaveClass("font-mono");
  });

  it("EditarContactoDialog usa FormDialogCancelarBoton y deshabilita cancelar cuando está ocupado", () => {
    hookState.isPending = true;
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <EditarContactoDialog open onOpenChange={onOpenChange} contactoActual="Ana" telefonoActual="55" />,
    );
    const cancelar = screen.getByRole("button", { name: "Cancelar" });
    expect(cancelar).toBeDisabled();
    fireEvent.click(cancelar);
    expect(onOpenChange).not.toHaveBeenCalled();

    hookState.isPending = false;
    rerender(
      <EditarContactoDialog open onOpenChange={onOpenChange} contactoActual="Ana" telefonoActual="55" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledOnce();
    expect(onOpenChange).toHaveBeenCalledWith(false);

    hookState.forceNullClose = true;
    rerender(
      <EditarContactoDialog open onOpenChange={onOpenChange} contactoActual="Ana" telefonoActual="55" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
    hookState.forceNullClose = false;
  });
});
