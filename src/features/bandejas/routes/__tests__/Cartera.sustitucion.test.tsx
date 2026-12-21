import { fireEvent, render, screen, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CarteraPendienteRow } from "../../types/bandejas";
import Cartera from "../Cartera";

const estado = vi.hoisted(() => ({ movil: false, filas: [] as CarteraPendienteRow[] }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ canRegistrarCobro: true, canRegistrarCobroLote: true }),
}));
vi.mock("@/hooks/shared", async importOriginal => ({
  ...await importOriginal<typeof import("@/hooks/shared")>(),
  useIsMobile: () => estado.movil,
}));
vi.mock("@/features/bandejas/hooks/useBandejas", () => ({
  useCarteraPendiente: () => ({ data: { rows: estado.filas }, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/catalogos/hooks", () => ({ useExchangeRates: () => ({ data: undefined }) }));
vi.mock("@/features/cobranza", () => ({
  DialogRecordatorioCobranza: ({ open, factura }: { open: boolean; factura: CarteraPendienteRow | null }) =>
    open && factura ? <div role="dialog">Recordatorio {factura.numero}</div> : null,
}));
vi.mock("@/features/facturacion", () => ({
  CobrosSinConfirmar: () => null,
  DialogCobroLoteCliente: ({ open, facturas }: { open: boolean; facturas: { numero: string }[] }) =>
    open ? <div role="dialog">{facturas.map(f => f.numero).join(", ")}</div> : null,
}));

function factura(numero: string, props: Partial<CarteraPendienteRow> = {}): CarteraPendienteRow {
  return {
    factura_id: numero, numero, cliente_id: "c1", cliente_nombre: "Cliente", embarque_id: null, expediente: null,
    fecha_emision: "2026-10-01", fecha_vencimiento: "2026-10-15", dias_vencido: 2,
    moneda: "MXN", total: 100, pagado: 0, saldo: 100, ultimo_contacto: null,
    estado: "Emitida", metodo_pago: "PPD", uuid_fiscal: "uuid-" + numero, ...props,
  };
}

function Pantalla() {
  return <MemoryRouter>
    <NuqsTestingAdapter><Cartera /></NuqsTestingAdapter>
  </MemoryRouter>;
}

const original = "F-1";
const marcar = (numero: string) => screen.getByRole("checkbox", { name: "Seleccionar factura " + numero });
const recordatorio = /Enviar recordatorio de pago para F-1/;
const motivo = /Completa la sustitución antes de cobrar/;
const cobrar = () => screen.getByRole("button", { name: "Cobro en lote" });

describe("Cobranza de facturas en sustitución", () => {
  beforeEach(() => {
    estado.movil = false;
    estado.filas = [factura(original, { en_sustitucion: true }), factura("F-2"), factura("F-3")];
  });

  it("permite consultar el original y explica el bloqueo al enfocar, sin recordar ni cobrar en lote", async () => {
    render(<Pantalla />);
    expect(screen.getByRole("link", { name: original })).toHaveAttribute("href", "/facturacion/F-1");
    expect(screen.queryByRole("button", { name: recordatorio })).not.toBeInTheDocument();
    expect(marcar(original)).toBeDisabled();
    const aviso = screen.getByLabelText(motivo);
    expect(aviso).toHaveAttribute("tabindex", "0");
    fireEvent.focus(aviso);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(motivo);
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todas" }));
    expect(marcar(original)).not.toBeChecked();
    fireEvent.click(cobrar());
    expect(screen.getByRole("dialog")).toHaveTextContent(/^F-2, F-3$/);
  });

  it("bloquea un lote ya seleccionado al actualizar la cartera y recupera las acciones al resolverse", () => {
    estado.filas = [factura(original), factura("F-2")];
    const vista = render(<Pantalla />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleccionar todas" }));
    expect(cobrar()).toBeEnabled();

    estado.filas = [factura(original, { en_sustitucion: true }), factura("F-2")];
    vista.rerender(<Pantalla />);
    const barra = screen.getByRole("region", { name: "Facturas seleccionadas" });
    expect(within(barra).getByText(motivo)).toBeVisible();
    expect(cobrar()).toBeDisabled();
    expect(screen.queryByRole("button", { name: recordatorio })).not.toBeInTheDocument();

    estado.filas = [factura(original), factura("F-2")];
    vista.rerender(<Pantalla />);
    expect(cobrar()).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: recordatorio }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Recordatorio F-1");
  });

  it("en móvil separa la sustitución de la cancelación y conserva la navegación al detalle", () => {
    estado.movil = true;
    estado.filas.push(factura("F-4", { cancellation_status: "verifying" }));
    render(<Pantalla />);
    const tarjeta = screen.getByRole("link", { name: "Ver factura F-1" });
    expect(tarjeta).toHaveAttribute("href", "/facturacion/F-1");
    expect(within(tarjeta).getByText(motivo)).toBeVisible();
    expect(marcar(original)).toBeDisabled();
    expect(marcar("F-4")).toBeDisabled();
    expect(screen.getByText(/cancelación en trámite/)).toBeVisible();
    fireEvent.click(marcar("F-2"));
    fireEvent.click(marcar("F-3"));
    fireEvent.click(cobrar());
    expect(screen.getByRole("dialog")).toHaveTextContent(/^F-2, F-3$/);
  });
});
