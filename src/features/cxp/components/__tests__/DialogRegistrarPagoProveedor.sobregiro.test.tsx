import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { FacturaCxP } from "@/features/cxp/services";

const mocks = vi.hoisted(() => ({
  cuentas: [
    { id: "cta-mxn", banco: "BBVA", alias: "Cuenta MXN", moneda: "MXN", activa: true, fecha_saldo_inicial: null },
    { id: "cta-usd", banco: "Banorte", alias: "Cuenta USD", numero_cuenta: "1190902020", moneda: "USD", activa: true, fecha_saldo_inicial: null },
  ],
  saldos: [
    { id: "cta-mxn", alias: "Cuenta MXN", banco: "BBVA", moneda: "MXN", saldo: 50000 },
    { id: "cta-usd", alias: "Cuenta USD", banco: "Banorte", moneda: "USD", saldo: 98 },
  ],
}));

vi.mock("@/features/tesoreria", () => ({
  useCuentasBancarias: () => ({ data: mocks.cuentas, isLoading: false, isError: false, refetch: vi.fn() }),
  useSaldosCuentas: () => ({ data: mocks.saldos, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/cxp/hooks", () => ({
  useFacturaProveedor: (_id: string | null, initial?: FacturaCxP) => ({ data: initial }),
  useIntentoPagoProveedor: () => ({ intento: null, confirmar: vi.fn(), disponible: true, guardando: false }),
}));
vi.mock("@/features/cxp/hooks/useIntentoPagoProveedor", () => ({
  useIntentoPagoProveedor: () => ({ intento: null, confirmar: vi.fn(), disponible: true, guardando: false }),
}));
vi.mock("@/features/cxp/hooks/useSaldoProveedorCxp", () => ({
  useSaldoProveedorCxp: () => ({ data: { saldoTotal: 1000, facturasAbiertas: 1 }, isLoading: false }),
}));
vi.mock("@/features/cxp/hooks/usePagoProveedorForm.tcDof", () => ({
  usePagoTcDof: () => ({ tcDof: null, cargandoTcDof: false, setTcManual: vi.fn(), setDiffManual: vi.fn(), aplicarTcDof: vi.fn() }),
}));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: "admin" }),
}));

import { DialogRegistrarPagoProveedor } from "../DialogRegistrarPagoProveedor";

const facturaUsd: FacturaCxP = {
  id: "fac-usd-1",
  updated_at: "2026-12-01T00:00:00Z",
  proveedor_id: "prov-1",
  proveedor_nombre: "Proveedor Global",
  proveedor_origen: "Extranjero",
  embarque_id: null,
  embarque_expediente: null,
  folio_proveedor: "SHX-1",
  folio_interno: "FP-000057",
  fecha_emision: "2026-11-01",
  fecha_vencimiento: "2026-12-30",
  dias_vencido: 0,
  moneda: "USD",
  total: 450,
  pagado: 0,
  notas_credito: 0,
  saldo: 450,
  estado: "Vigente",
  estatus: "Vigente",
  tipo_cambio_usd: 19.7268,
  estado_aprobacion: "aprobada",
  motivo_rechazo: null,
  categoria_presupuesto_id: null,
  categoria_nombre: null,
  subtotal: 450,
  iva: 0,
  ieps: 0,
  retenciones: 0,
  rfc_proveedor: null,
  uuid_fiscal: null,
  dias_credito: 30,
  notas: null,
  archivo_xml_url: null,
  archivo_pdf_url: null,
  uuid_verificado: false,
  uuid_verificado_fecha: null,
  uuid_estatus_sat: null,
  fecha_programada_pago: null,
  fecha_cancelacion: null,
  motivo_cancelacion: null,
  cancelada_por: null,
  created_by: null,
  flags: { parcial: false, parcialPct: 0, ncAplicada: false, satVerificada: false, canceladaPor: null },
};

function renderDialog(factura: FacturaCxP) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <DialogRegistrarPagoProveedor open onOpenChange={vi.fn()} factura={factura} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("DialogRegistrarPagoProveedor — moneda, sobregiro y foco", () => {
  beforeEach(() => {
    mocks.saldos[1].saldo = 98;
  });

  it("autoselecciona cuenta bancaria de la misma moneda, bloquea sobregiro y enfoca monto al abrir", async () => {
    renderDialog(facturaUsd);

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: /Cuenta bancaria/i })).toHaveTextContent(
        /Cuenta USD — Banorte · •2020 \(USD\)/,
      );
    });

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/Saldo insuficiente/i);
    expect(alerta).toHaveTextContent(/98\.00/);

    const btnRegistrar = screen.getByRole("button", { name: "Registrar pago" });
    expect(btnRegistrar).toBeDisabled();

    // El campo monto recibe autofocus para no abrir el tooltip de Fecha de pago sobre los KPIs
    expect(document.activeElement?.id).toBe("pago-prov-monto");
  });

  it("con dos cuentas exige elegir y después conserva habilitada la confirmación del pago", async () => {
    mocks.saldos[1].saldo = 500;
    mocks.cuentas.push({ ...mocks.cuentas[1], id: "otra", numero_cuenta: "777772121" });
    try {
      renderDialog(facturaUsd);
      const selector = screen.getByRole("combobox", { name: /Cuenta bancaria/i });
      const boton = screen.getByRole("button", { name: "Registrar pago" });
      expect(boton).toBeDisabled();
      expect(selector).toHaveTextContent(/Selecciona la cuenta/);
      fireEvent.keyDown(selector, { key: "Enter" });
      fireEvent.keyDown(await screen.findByRole("option", { name: /•2020/ }), { key: "Enter" });
      await waitFor(() => expect(screen.getByRole("button", { name: "Registrar pago" })).toBeEnabled());
      expect(selector).toHaveTextContent(/•2020/);
      expect(screen.getByText("Revisa el pago antes de guardar")).toBeVisible();
      expect(screen.queryByText(/1190902020/)).toBeNull();
    } finally {
      mocks.cuentas.pop();
    }
  });

  it("habilita Registrar pago cuando el saldo disponible cubre el monto", async () => {
    mocks.saldos[1].saldo = 500;
    renderDialog(facturaUsd);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Registrar pago" })).toBeEnabled();
    });
    expect(screen.queryByText(/Saldo insuficiente/i)).not.toBeInTheDocument();
  });
});
