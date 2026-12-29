import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWrapper } from "@/test/utils/queryWrapper";
import { fetchTcDofPorFecha } from "@/features/catalogos/services/tipoCambioDof";
import { DialogNotaCreditoProveedor } from "../DialogNotaCreditoProveedor";

const { guardar, adjuntos } = vi.hoisted(() => ({ guardar: vi.fn(), adjuntos: vi.fn() }));
vi.mock("@/features/cxp/hooks/useNotasCreditoProveedor", () => ({
  useCrearNotaCredito: () => ({ mutateAsync: guardar, isPending: false }),
  useSubirArchivosNcProveedor: () => ({ mutateAsync: adjuntos, isPending: false }),
}));
vi.mock("@/features/catalogos/services/tipoCambioDof", () => ({ fetchTcDofPorFecha: vi.fn() }));
vi.mock("@/hooks/shared", () => ({ useOrgFilter: () => ({ organizationId: "org-fixture" }) }));
vi.mock("@/features/cxp/services", () => ({ subirArchivosNcProveedor: adjuntos }));
vi.mock("../CargaXmlNcSection", () => ({ CargaXmlNcSection: () => null }));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <div>{children}{footer}</div>,
}));
const consultar = vi.mocked(fetchTcDofPorFecha);

beforeEach(() => {
  consultar.mockReset();
  consultar.mockResolvedValue(null);
  guardar.mockReset();
  guardar.mockResolvedValue({ id: "nc-fixture" });
});

function abrir() {
  const cerrar = vi.fn();
  render(<DialogNotaCreditoProveedor open onOpenChange={cerrar} facturaId="factura-fixture" monedaFactura="USD" saldoFactura={95} />, {
    wrapper: createWrapper(),
  });
  fireEvent.change(screen.getByLabelText("Folio NC *"), { target: { value: " NC-PRUEBA " } });
  fireEvent.change(screen.getByLabelText("Monto *"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Base sin impuestos *"), { target: { value: "1" } });
  return cerrar;
}

async function elegirMxn() {
  fireEvent.keyDown(screen.getByRole("combobox", { name: /Moneda de la NC/ }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "MXN" }));
}

describe("Preview y payload de la NC usan el mismo TC", () => {
  it("identifica los selectores obligatorios de moneda y motivo y conserva el motivo elegido", async () => {
    abrir();
    expect(screen.getByRole("combobox", { name: /Moneda de la NC/ })).toHaveAttribute("aria-required", "true");
    const motivo = screen.getByRole("combobox", { name: /Motivo/ });
    expect(motivo).toHaveAttribute("aria-required", "true");

    fireEvent.keyDown(motivo, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Bonificación" }));
    expect(motivo).toHaveTextContent("Bonificación");
  });

  it.each([
    { tc: "0.5", equivalente: "2.00" },
    { tc: "1", equivalente: "1.00" },
    { tc: "20", equivalente: "0.05" },
  ])("MXN 1 con TC $tc muestra USD $equivalente y envía el TC capturado", async ({ tc, equivalente }) => {
    const cerrar = abrir();
    await elegirMxn();
    fireEvent.change(screen.getByLabelText(/Tipo de cambio/), { target: { value: tc } });
    expect(screen.getByText(/Equivale a/)).toHaveTextContent(`TC ${tc} MXN por 1 USD (capturado)`);
    expect(screen.getByText(/Equivale a/)).toHaveTextContent(equivalente);
    expect(screen.getByRole("button", { name: "Registrar" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1));
    expect(guardar).toHaveBeenCalledWith(expect.objectContaining({
      proveedor_factura_id: "factura-fixture", folio_nc: "NC-PRUEBA", monto: 1, moneda: "MXN", tipo_cambio: Number(tc), estado: "Borrador",
    }));
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false));
    expect(adjuntos).not.toHaveBeenCalled();
  });

  it("el campo vacío muestra la publicación DOF y envía exactamente la cotización mostrada", async () => {
    consultar.mockResolvedValue({ usdMxn: 18.1903, eurMxn: null, fecha: "2026-10-02", exacto: false });
    abrir();
    await elegirMxn();
    await waitFor(() => expect(screen.getByText(/Equivale a/)).toHaveTextContent("TC 18.1903 MXN por 1 USD (TC del catálogo para 2026-10-02)"));
    expect(screen.getByText(/Equivale a/)).toHaveTextContent("0.06");
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ tipo_cambio: 18.1903, monto: 1, moneda: "MXN" })));
  });

  it("borrar el TC manual y salir del campo mantiene vacío y vuelve al DOF antes de registrar", async () => {
    consultar.mockResolvedValue({ usdMxn: 18.1903, eurMxn: null, fecha: "2026-10-02", exacto: false });
    abrir();
    await elegirMxn();
    const campo = screen.getByLabelText(/Tipo de cambio/);
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: "0.5" } });
    expect(screen.getByText(/Equivale a/)).toHaveTextContent("TC 0.5 MXN por 1 USD (capturado)");
    fireEvent.change(campo, { target: { value: "" } });
    fireEvent.blur(campo);
    expect(campo).toHaveDisplayValue("");
    await waitFor(() => expect(screen.getByText(/Equivale a/)).toHaveTextContent("TC 18.1903 MXN por 1 USD (TC del catálogo para 2026-10-02)"));
    expect(screen.getByText(/Equivale a/)).toHaveTextContent("0.06");
    expect(screen.getByRole("button", { name: "Registrar" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ tipo_cambio: 18.1903, monto: 1, moneda: "MXN" })));
  });

  it.each(["0", "-0.5"])("TC %s impide enviar y no promete aplicar DOF", async (tc) => {
    abrir();
    await elegirMxn();
    fireEvent.change(screen.getByLabelText(/Tipo de cambio/), { target: { value: tc } });
    expect(screen.getByText(/El tipo de cambio debe ser un número positivo/)).toBeInTheDocument();
    expect(screen.queryByText(/Equivale a/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    expect(guardar).not.toHaveBeenCalled();
  });

  it("la ausencia de DOF bloquea el registro hasta que el usuario capture una paridad válida", async () => {
    abrir();
    await elegirMxn();
    await waitFor(() => expect(screen.getByText(/No hay tipo de cambio DOF disponible/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Registrar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    expect(guardar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Tipo de cambio/), { target: { value: "0.5" } });
    expect(screen.getByRole("button", { name: "Registrar" })).toBeEnabled();
  });

  it.each(["USD", "EUR"] as const)("misma moneda %s conserva valuación MXN separada y deuda nominal", async (moneda) => {
    render(<DialogNotaCreditoProveedor open onOpenChange={vi.fn()} facturaId="f" monedaFactura={moneda} saldoFactura={1} />, { wrapper: createWrapper() });
    fireEvent.change(screen.getByLabelText("Folio NC *"), { target: { value: "NC" } });
    fireEvent.change(screen.getByLabelText("Monto *"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Base sin impuestos *"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/Tipo de cambio/), { target: { value: "20" } });
    expect(screen.getByText(/Valuación:/)).toHaveTextContent("20 MXN");
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ monto: 1, subtotal: 1, moneda, tipo_cambio: null, tipo_cambio_mxn: 20 })));
  });

  it("base vacía bloquea; retenciones permiten base mayor que total", async () => {
    abrir(); await elegirMxn();
    fireEvent.change(screen.getByLabelText(/Tipo de cambio/), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Base sin impuestos *"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Registrar" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Monto *"), { target: { value: "94" } });
    fireEvent.change(screen.getByLabelText("Base sin impuestos *"), { target: { value: "100" } });
    expect(screen.getByText(/Impuestos netos/)).toHaveTextContent("-6.00");
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    await waitFor(() => expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ monto: 94, subtotal: 100, tipo_cambio_mxn: 1, tipo_cambio: 20 })));
  });

  it("una conversión que desborda tampoco permite enviar un importe sin valuación", async () => {
    abrir();
    await elegirMxn();
    fireEvent.change(screen.getByLabelText("Monto *"), { target: { value: "1e308" } });
    fireEvent.change(screen.getByLabelText(/Tipo de cambio/), { target: { value: "0.0001" } });
    expect(screen.queryByText(/Equivale a/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
    expect(guardar).not.toHaveBeenCalled();
  });
});
