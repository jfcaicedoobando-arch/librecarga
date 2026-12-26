import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { LiquidacionRow } from "@/features/comisiones/services";

const reg = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));

vi.mock("@/features/comisiones/hooks", () => ({
  useRegistrarPagoLiquidacion: () => reg,
}));
vi.mock("@/lib/date/today", () => ({ todayLocalISO: () => "2026-10-15" }));
vi.mock("@/lib/date/mx", () => ({ hoyMx: () => "2026-10-15" }));
vi.mock("@/components/ui/date-picker-mx", () => ({
  DatePickerMx: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} aria-label="Fecha" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ open, children, footer }: { open: boolean; children: React.ReactNode; footer: React.ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}));

import { DialogRegistrarPagoLiquidacion } from "../DialogRegistrarPagoLiquidacion";

const liq = (id: string, periodo = "2026-10") =>
  ({ id, periodo, total_mxn: 1200 } as unknown as LiquidacionRow);

describe("DialogRegistrarPagoLiquidacion", () => {
  beforeEach(() => {
    reg.mutate.mockReset();
    reg.isPending = false;
  });

  it("reinicia fecha, método y referencia al cerrar o cambiar de liquidación", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <DialogRegistrarPagoLiquidacion open onOpenChange={onOpenChange} liq={liq("l-1")} />,
    );
    fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Referencia"), { target: { value: "REF-1" } });
    expect(screen.getByLabelText("Referencia")).toHaveValue("REF-1");

    rerender(<DialogRegistrarPagoLiquidacion open={false} onOpenChange={onOpenChange} liq={liq("l-1")} />);
    rerender(<DialogRegistrarPagoLiquidacion open onOpenChange={onOpenChange} liq={liq("l-1")} />);
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-10-15");
    expect(screen.getByLabelText("Referencia")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Referencia"), { target: { value: "REF-2" } });
    rerender(<DialogRegistrarPagoLiquidacion open onOpenChange={onOpenChange} liq={liq("l-2", "2026-09")} />);
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-10-15");
    expect(screen.getByLabelText("Referencia")).toHaveValue("");
  });

  it("bloquea el doble envío cuando la mutación está pendiente", () => {
    reg.isPending = true;
    render(<DialogRegistrarPagoLiquidacion open onOpenChange={vi.fn()} liq={liq("l-1")} />);
    fireEvent.click(screen.getByRole("button", { name: /registrar/i }));
    expect(reg.mutate).not.toHaveBeenCalled();
  });

  it("evita un segundo mutate si isPending cambia antes del re-render", () => {
    render(<DialogRegistrarPagoLiquidacion open onOpenChange={vi.fn()} liq={liq("l-1")} />);
    const button = screen.getByRole("button", { name: /registrar/i });
    expect(button).not.toBeDisabled();
    reg.isPending = true;
    fireEvent.click(button);
    expect(reg.mutate).not.toHaveBeenCalled();
  });

  it("DialogRegistrarPagoLiquidacion cierra el diálogo al presionar Cancelar", () => {
    const onOpenChange = vi.fn();
    render(<DialogRegistrarPagoLiquidacion open onOpenChange={onOpenChange} liq={liq("l-1")} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
