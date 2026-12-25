import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AplicarAnticipoDialog } from "../AplicarAnticipoDialog";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

vi.mock("@/lib/date/mx", () => ({ hoyMx: () => "2026-10-15" }));
vi.mock("@/features/catalogos/hooks", () => ({
  useTcDofPorFecha: () => ({ data: { usdMxn: 20, eurMxn: 22, fecha: "2026-10-15", exacto: true } }),
}));
vi.mock("@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations", () => ({
  useAplicarAnticipo: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/features/anticipos-proveedor/components/SelectorFacturaAbierta", () => ({
  SelectorFacturaAbierta: () => <div data-testid="selector-factura" />,
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({
    open,
    title,
    footer,
    children,
  }: {
    open: boolean;
    title: ReactNode;
    footer: ReactNode;
    children: ReactNode;
  }) =>
    open ? (
      <div role="dialog">
        <h2>{title}</h2>
        {children}
        <div>{footer}</div>
      </div>
    ) : null,
}));

const anticipo = {
  id: "a1",
  proveedor_id: "p1",
  proveedor_nombre: "Prov SA",
  moneda: "MXN",
  disponible: 500,
  aplicado: 0,
  monto: 500,
  fecha_anticipo: "2026-10-01",
  estado: "disponible",
} as unknown as AnticipoProveedorRow;

describe("AplicarAnticipoDialog cancelar", () => {
  it("cierra el diálogo mediante el botón Cancelar de fallback", () => {
    const onOpenChange = vi.fn();
    render(<AplicarAnticipoDialog open onOpenChange={onOpenChange} anticipo={anticipo} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("no renderiza diálogo de aplicación sin anticipo", () => {
    const { container } = render(<AplicarAnticipoDialog open onOpenChange={vi.fn()} anticipo={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
