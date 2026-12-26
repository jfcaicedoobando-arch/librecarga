import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CorregirPagoProveedor } from "../CorregirPagoProveedor";
import type { PagoEditable } from "../../hooks/usePagoProveedorForm";

const h = vi.hoisted(() => ({
  role: "contador", rpc: vi.fn(), fallo: false, actual: true, cerrar: vi.fn(), invalidar: vi.fn(), avisar: vi.fn(),
}));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "persona" } }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: h.role }) }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: "org" }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ isCurrent: () => h.actual }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: h.avisar }));
vi.mock("../../hooks/usePagosProveedor", () => ({ invalidatePagoProveedorQueries: h.invalidar }));
vi.mock("@/features/tesoreria", () => ({ useCuentasBancarias: () => ({
  data: [
    { id: origen, alias: "Origen", banco: "Banco", numero_cuenta: "12981234", moneda: "MXN", fecha_saldo_inicial: "2027-01-10" },
    { id: destino, alias: "Destino", banco: "Banco", numero_cuenta: "5678", moneda: "MXN", fecha_saldo_inicial: "2027-01-12" },
    { id: "otra", alias: "Divisas", banco: "Banco", moneda: "USD" },
  ], isError: h.fallo,
}) }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: {
    value: string; onValueChange: (id: string) => void; children: React.ReactNode; disabled: boolean;
  }) => <select id="cuenta-pago-revisada" value={value} disabled={disabled} onChange={e => onValueChange(e.target.value)}>
    {children}
  </select>,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));
vi.mock("@/components/ui/date-picker-mx", () => ({
  DatePickerMx: ({ value, onChange, disabled }: { value: string; onChange: (fecha: string) => void; disabled: boolean }) =>
    <input id="fecha-pago-revisada" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />,
}));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ footer, children, onOpenChange }: {
    footer: React.ReactNode; children: React.ReactNode; onOpenChange: (o: boolean) => void;
  }) => <div>{children}{footer}<button onClick={() => onOpenChange(false)}>Cerrar</button></div>,
}));

const origen = "20000000-0000-4000-8000-000000000001";
const destino = "20000000-0000-4000-8000-000000000002";
const factura = { id: "20000000-0000-4000-8000-000000000003", folio_proveedor: "F-2", folio_interno: "QA", proveedor_nombre: "Mar" };
const pago: PagoEditable = {
  id: "pago", fecha_pago: "2027-01-12", monto: 55, moneda: "MXN", metodo_pago: "Transferencia",
  tipo_cambio_usd: null, cuenta_bancaria_id: origen, referencia: null, notas: null, diferencia_cambiaria_mxn: null,
};
const version = "f".repeat(64);
const propuesta = {
  estado: "propuesta", version, origen, fecha: pago.fecha_pago, importe: 55, moneda: "MXN", factura: factura.id,
  referencia: "SPEI-2027-QA", concepto: "Depósito de prueba", saldoOrigen: 100, saldoDestino: 600,
};
const mostrar = () => render(<QueryClientProvider client={new QueryClient()}>
  <MemoryRouter><CorregirPagoProveedor factura={factura} pago={pago} cerrar={h.cerrar} /></MemoryRouter>
</QueryClientProvider>);
const fecha = (value: string) => fireEvent.change(screen.getByLabelText("Fecha del cargo"), { target: { value } });
const cambiarBanco = () => fireEvent.change(screen.getByRole("combobox"), { target: { value: destino } });
const boton = (name: string) => screen.getByRole("button", { name });
const revisar = () => fireEvent.click(boton("Revisar cambio"));

beforeEach(() => {
  vi.clearAllMocks();
  h.actual = true;
  h.fallo = false;
  h.role = "contador";
  h.rpc.mockReset().mockResolvedValueOnce({ data: propuesta });
});

it.each(["auxiliar_contable", "ejecutivo_cobranza", "super_admin"])("sin autorización para %s", role => {
  h.role = role;
  mostrar();
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("sin saldo verificable o sin fecha no envía la solicitud", () => {
  h.fallo = true;
  mostrar();
  cambiarBanco();
  fecha("");
  expect(screen.getByRole("alert")).toHaveTextContent("verificar las cuentas");
  revisar();
  expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.click(boton("Cerrar"));
  expect(h.cerrar).toHaveBeenCalled();
});

it("bloquea la fecha previa a la apertura y remite al despacho", () => {
  mostrar();
  fecha("2027-01-09");
  expect(screen.getByRole("alert")).toHaveTextContent(/Conserva el pago.*LibrePaq/);
  revisar();
  expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.click(boton("Cancelar"));
  expect(h.cerrar).toHaveBeenCalled();
});

it("el tesorero revisa el cargo del PDF y ambos saldos antes de confirmar", async () => {
  h.role = "tesorero";
  h.rpc.mockResolvedValueOnce({ data: { estado: "registrado", movimiento: origen } });
  mostrar();
  expect(screen.getByText(/Destino — Banco · •5678/)).toBeVisible();
  expect(screen.queryByText(/Divisas/)).toBeNull();
  expect(boton("Revisar cambio")).toBeDisabled();
  cambiarBanco();
  revisar();
  expect(await screen.findByText(/SPEI-2027-QA/)).toBeVisible();
  expect(screen.getByText(/100.00 → MXN 155.00/)).toBeVisible();
  expect(screen.getByText(/600.00 → MXN 545.00/)).toBeVisible();
  expect(boton("Confirmar corrección")).toBeDisabled();
  expect(screen.getByRole("combobox")).toBeDisabled();
  expect(h.rpc).toHaveBeenCalledWith("banco_corregir_pago_proveedor", {
    p_pago: pago.id, p_cuenta: destino, p_fecha: pago.fecha_pago, p_version: null, p_motivo: null,
  });
  fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: " Cotejo del comprobante " } });
  fireEvent.click(boton("Confirmar corrección"));
  const enlace = await screen.findByRole("link", { name: "Abrir estado bancario" });
  expect(enlace).toHaveAttribute("href", `/tesoreria/conciliacion?cuenta=${destino}&mes=2027-01`);
  expect(screen.getByRole("status")).toHaveTextContent("Referencia SPEI-2027-QA");
  expect(h.cerrar).not.toHaveBeenCalled();
  expect(h.rpc).toHaveBeenLastCalledWith("banco_corregir_pago_proveedor", {
    p_pago: pago.id, p_cuenta: destino, p_fecha: pago.fecha_pago, p_version: version, p_motivo: "Cotejo del comprobante",
  });
  expect(h.invalidar).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Confirmar corrección" })).not.toBeInTheDocument();
});

it("al modificar solo fecha muestra el efecto en cortes y permite volver", async () => {
  h.rpc.mockResolvedValueOnce({ data: { estado: "sin_cambios", movimiento: origen } });
  mostrar();
  fecha("2027-01-10");
  revisar();
  expect(await screen.findByText(/saldo actual se mantiene/)).toBeVisible();
  fireEvent.click(boton("Volver"));
  revisar();
  await waitFor(() => expect(h.cerrar).toHaveBeenCalled());
  expect(h.avisar).toHaveBeenCalledWith(undefined, { title: expect.stringContaining("ya tiene") });
});

it.each([
  [{ error: { message: "LC_PAGO_CLASIFICACION" } }, "Clasifica el cargo"],
  [{ error: { message: "LC_PAGO_SALDO" } }, "cortes intermedios"],
  [{ error: { message: "LC_PAGO_SOPORTE" } }, "único cargo"],
  [{ error: { message: "LC_PAGO_CERRADO" } }, "cerrado"],
  [{ error: { message: "error desconocido" } }, "Revisa ambas"],
  [{ data: { ...propuesta, importe: 58 } }, "cambió"],
  [{ data: {} }, "verificar el resultado"],
])("invalida la propuesta ante %j", async (respuesta, mensaje) => {
  h.rpc.mockReset().mockResolvedValue({ ...respuesta });
  mostrar();
  cambiarBanco();
  revisar();
  expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
  expect(h.cerrar).not.toHaveBeenCalled();
});

it("ignora las respuestas posteriores al cambio de empresa", async () => {
  h.actual = false;
  mostrar();
  cambiarBanco();
  revisar();
  await waitFor(() => expect(h.rpc).toHaveBeenCalled());
  expect(screen.queryByText(/SPEI/)).toBeNull();
});
