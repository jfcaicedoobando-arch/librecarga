import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DevolverAnticipoDialog } from "../DevolverAnticipoDialog";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

const formState = vi.hoisted(() => ({
  medio: "Bancario" as "Efectivo" | "Bancario",
  isPending: false,
  isDirty: false,
  monto: 500,
  disponible: 500,
  moneda: "MXN",
  fecha: "2026-10-15",
  cuentaId: "cta-1",
  referencia: "",
  motivo: "",
  medioValido: true,
  excede: false,
  otraCuenta: false,
  cuentaOriginal: true,
  cuentasDeMoneda: [
    { id: "cta-1", alias: "Operativa", banco: "BBVA", moneda: "MXN", numero_cuenta: "12345678" },
    { id: "cta-2", alias: "Reserva", banco: "Santander", moneda: "MXN", numero_cuenta: "87654321" },
  ],
  setMedio: vi.fn(),
  setMonto: vi.fn(),
  setFecha: vi.fn(),
  setCuentaId: vi.fn(),
  setReferencia: vi.fn(),
  setMotivo: vi.fn(),
  handleConfirm: vi.fn(),
}));

vi.mock("@/lib/date/mx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/date/mx")>()),
  hoyMx: () => "2026-10-15",
}));
vi.mock("@/features/anticipos-proveedor/hooks/useDevolverAnticipoForm", () => ({
  useDevolverAnticipoForm: () => formState,
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({
    open,
    onOpenChange,
    title,
    footer,
    children,
  }: {
    open: boolean;
    onOpenChange: (o: boolean) => void;
    title: ReactNode;
    footer: ReactNode;
    children: ReactNode;
  }) =>
    open ? (
      <div role="dialog">
        <h2>{title}</h2>
        <button type="button" onClick={() => onOpenChange(false)}>Cerrar X</button>
        {children}
        <div>{footer}</div>
      </div>
    ) : null,
}));

const anticipo = {
  id: "ant-1",
  proveedor_nombre: "Naviera MX",
  moneda: "MXN",
  disponible: 500,
  fecha_anticipo: "2026-10-01",
} as unknown as AnticipoProveedorRow;

describe("DevolverAnticipoDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    formState.medio = "Bancario";
    formState.isPending = false;
    formState.fecha = "2026-10-15";
  });

  it("no renderiza nada sin anticipo", () => {
    const { container } = render(<DevolverAnticipoDialog open onOpenChange={vi.fn()} anticipo={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("permite cambiar medio, elegir cuenta, escribir motivo, confirmar y cerrar", () => {
    const onOpenChange = vi.fn();
    render(<DevolverAnticipoDialog open onOpenChange={onOpenChange} anticipo={anticipo} />);

    fireEvent.click(screen.getByRole("combobox", { name: "Medio de devolución" }));
    fireEvent.click(screen.getByRole("option", { name: "Efectivo" }));
    expect(formState.setMedio).toHaveBeenCalledWith("Efectivo");

    fireEvent.click(screen.getByRole("combobox", { name: "Cuenta bancaria donde entró el dinero" }));
    expect(screen.getByRole("option", { name: /Operativa — BBVA/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Reserva — Santander/ }));
    expect(formState.setCuentaId).toHaveBeenCalledWith("cta-2");

    fireEvent.change(screen.getByLabelText("¿Por qué nos devolvieron el anticipo?"), {
      target: { value: "Servicio cancelado" },
    });
    expect(formState.setMotivo).toHaveBeenCalledWith("Servicio cancelado");

    fireEvent.click(screen.getByRole("button", { name: "Registrar devolución" }));
    expect(formState.handleConfirm).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Volver" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByRole("button", { name: "Cerrar X" }));
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it("bloquea confirmación cuando la fecha es inválida y limpia el estado al cerrar", () => {
    const onOpenChange = vi.fn();
    render(<DevolverAnticipoDialog open onOpenChange={onOpenChange} anticipo={anticipo} />);

    const fecha = screen.getByLabelText("Fecha de la devolución");
    fireEvent.change(fecha, { target: { value: "99/99/2026" } });
    fireEvent.blur(fecha);
    const submit = screen.getByRole("button", { name: "Registrar devolución" });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(formState.handleConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cerrar X" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
