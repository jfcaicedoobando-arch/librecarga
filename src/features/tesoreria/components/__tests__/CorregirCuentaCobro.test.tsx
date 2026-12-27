import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { PagoDetalle } from "../../domain/pagoDetalle";
import { CorregirCuentaCobro } from "../CorregirCuentaCobro";

const h = vi.hoisted(() => ({
  piloto: true, role: "contador", rpc: vi.fn(), corte: "2027-01-01", organizacion: "empresa-1", fallo: false, reintentar: vi.fn(),
}));
vi.mock("@/lib/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "persona" } }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: h.role }) }));
vi.mock("@/hooks/shared/usePilotoBancario", () => ({ usePilotoBancario: () => h.piloto }));
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => ({ organizationId: h.organizacion }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthOperationScope: () => ({ isCurrent: () => true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("../../hooks/useTesoreriaCuentas", () => ({ useCuentasBancarias: () => ({
  data: [{ id: "cuenta", banco: "Banco Demo", alias: "Destino", moneda: "MXN", fecha_saldo_inicial: h.corte,
    numero_cuenta: "123456770123" }], isSuccess: !h.fallo, isError: h.fallo, refetch: h.reintentar,
}) }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children, disabled }: {
    value: string; onValueChange: (id: string) => void; children: React.ReactNode; disabled: boolean;
  }) => <select id="cuenta-cobro-correccion" value={value} disabled={disabled} onChange={e => onValueChange(e.target.value)}>
    <option value="">Selecciona</option>{children}
  </select>,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
  SelectTrigger: () => null, SelectValue: () => null,
}));

const detalle: PagoDetalle = {
  tipo: "cobro", movimiento: null, aplicaciones: [],
  pago: {
    id: "cobro", tipo: "cobro", fecha: "2027-01-01", contraparte: "Cliente de prueba",
    contraparte_id: null, moneda: "MXN", monto: 25, tipo_cambio: null, monto_mxn: 25,
    metodo_pago: "03", referencia: "prueba", cuenta_bancaria_id: null, cuenta_alias: null,
    cuenta_banco: null, notas: null, embarque_id: null, diferencia_cambiaria_mxn: 0, estado_rep: "Timbrado",
    folio_rep: null, es_ajuste: false, lote_id: null, estado: null, saldo_disponible: null, created_by: null, created_at: null,
  },
};
const version = "1".repeat(64);
const propuesta = { estado: "propuesta", version, origen: null, movimiento: null, importe: 25, fecha: "2027-01-01", moneda: "MXN" };
const mostrar = (registro = detalle) => render(<QueryClientProvider client={new QueryClient()}>
  <CorregirCuentaCobro detalle={registro} />
</QueryClientProvider>);
function seleccionar() {
  fireEvent.click(screen.getByRole("button", { name: /Identificar banco/ }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "cuenta" } });
}

beforeEach(() => {
  h.fallo = false;
  h.role = "contador";
  h.piloto = true;
  h.corte = "2027-01-01";
  h.rpc.mockReset().mockResolvedValueOnce({ data: propuesta });
});

it.each(["auxiliar_contable", "ejecutivo_cobranza", "super_admin", "gerente_visor"])("no habilita la corrección para %s", role => {
  h.role = role;
  mostrar();
  expect(screen.queryByRole("button")).toBeNull();
});

it("no muestra la acción fuera del piloto", () => {
  h.piloto = false;
  mostrar();
  expect(screen.queryByRole("button")).toBeNull();
});

it("bloquea el prearranque antes de la vista previa", () => {
  h.corte = "2027-01-02";
  mostrar();
  fireEvent.click(screen.getByRole("button", { name: /Identificar banco/ }));
  expect(screen.getByRole("option", { name: /Inicia el 02\/01\/2027 · Posterior al cobro/ })).toBeVisible();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "cuenta" } });
  expect(screen.getByRole("alert")).toHaveTextContent(/01\/01\/2027.*02\/01\/2027/);
  const enlace = screen.getByRole("link", { name: /Ver enero en Destino/ });
  expect(enlace.getAttribute("href")).toMatch(/conciliacion\?cuenta=cuenta&mes=2027-01$/);
  expect(enlace).toHaveAttribute("target", "_blank");
  expect(screen.getByRole("alert")).toHaveTextContent(/No registres otro abono.*LibrePaq.*saldo de apertura/);
  expect(screen.getByRole("button", { name: "Revisar cambio" })).toBeDisabled();
  expect(h.rpc).not.toHaveBeenCalled();
});

it("el límite inicial es inclusivo y la corrección requiere propuesta, comprobante y confirmación", async () => {
  h.role = "tesorero";
  h.rpc.mockResolvedValueOnce({ data: { estado: "registrado", movimiento: "00000000-1234-4789-a123-456789123456" } });
  mostrar();
  seleccionar();
  expect(screen.getByText("Destino — Banco Demo · •0123 (MXN) · Inicia el 01/01/2027")).toBeVisible();
  expect(screen.queryByText(/12345677/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Revisar cambio" }));
  const confirmar = await screen.findByRole("button", { name: "Confirmar cuenta" });
  expect(confirmar).toBeDisabled();
  expect(h.rpc).toHaveBeenCalledTimes(1);
  expect(h.rpc).toHaveBeenCalledWith("banco_corregir_cobro", {
    p_pago: "cobro", p_cuenta: "cuenta", p_version: null, p_motivo: null,
  });
  fireEvent.change(screen.getByLabelText(/Motivo y referencia/), { target: { value: "Comprobante del cliente" } });
  fireEvent.click(confirmar);
  await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(2));
  expect(h.rpc).toHaveBeenLastCalledWith("banco_corregir_cobro", {
    p_pago: "cobro", p_cuenta: "cuenta", p_version: version, p_motivo: "Comprobante del cliente",
  });
  expect(await screen.findByText(/Falta el cotejo bancario/)).toBeVisible();
});

it("una respuesta obsoleta no habilita la confirmación", async () => {
  h.rpc.mockReset().mockResolvedValue({ data: { ...propuesta, importe: 20 } });
  mostrar();
  seleccionar();
  fireEvent.click(screen.getByRole("button", { name: "Revisar cambio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("cambió");
  expect(screen.queryByRole("button", { name: "Confirmar cuenta" })).toBeNull();
});

it("al cancelar la propuesta o cambiar de empresa se descarta la confirmación", async () => {
  const v = mostrar();
  seleccionar();
  fireEvent.click(screen.getByRole("button", { name: "Revisar cambio" }));
  await screen.findByRole("button", { name: "Confirmar cuenta" });
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.queryByRole("combobox")).toBeNull();
  seleccionar();
  h.organizacion = "empresa-2";
  v.rerender(<QueryClientProvider client={new QueryClient()}>
    <CorregirCuentaCobro detalle={detalle} />
  </QueryClientProvider>);
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(h.rpc).toHaveBeenCalledTimes(1);
  h.organizacion = "empresa-1";
});

it("permite reintentar cuentas y no prepara sin datos fiables", () => {
  h.fallo = true;
  mostrar();
  fireEvent.click(screen.getByRole("button", { name: /Identificar banco/ }));
  fireEvent.click(screen.getByRole("button", { name: "Reintentar cuentas" }));
  expect(h.reintentar).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "Revisar cambio" })).toBeDisabled();
});

it.each([
  [{ error: { message: "LC_COBRO_ENVIADO" } }, /actividad de envío/],
  [{ error: { message: "OTRO" } }, /Revisa la cuenta/],
  [{ data: { ...propuesta, version: null } }, /verificar el resultado/],
] as const)("aborta ante error o respuesta inválida", async (respuesta, mensaje) => {
  h.rpc.mockReset().mockResolvedValue(respuesta);
  mostrar();
  seleccionar();
  fireEvent.click(screen.getByRole("button", { name: "Revisar cambio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(mensaje);
  expect(screen.queryByRole("button", { name: "Confirmar cuenta" })).toBeNull();
});

it("resuelve una confirmación anterior sin volver a guardar", async () => {
  h.rpc.mockReset().mockResolvedValue({ data: { estado: "sin_cambios", movimiento: "00000000-1234-4789-a123-456789123456" } });
  mostrar();
  seleccionar();
  fireEvent.click(screen.getByRole("button", { name: "Revisar cambio" }));
  expect(await screen.findByText("La cuenta ya estaba registrada.")).toBeVisible();
  expect(h.rpc).toHaveBeenCalledTimes(1);
});
