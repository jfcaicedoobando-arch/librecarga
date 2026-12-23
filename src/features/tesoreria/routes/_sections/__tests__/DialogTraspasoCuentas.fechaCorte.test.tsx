import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode, FormEventHandler } from "react";
import type { Tables } from "@/integrations/supabase/types";
const registrar = vi.hoisted(() => vi.fn());
const org = { organizationId: "org", orgListo: true };
const datos = (saldo = 20) => [
  { id: "origen", moneda: "MXN", saldo },
  { id: "nueva", moneda: "MXN", saldo: 20 },
];
const saldos = {
  data: datos() as ReturnType<typeof datos> | undefined,
  isLoading: false, isFetching: false, isPlaceholderData: false, isError: false, refetch: vi.fn(),
};
vi.mock("@/hooks/shared/useOrgFilter", () => ({ useOrgFilter: () => org }));
vi.mock("@/features/tesoreria/hooks/useTesoreriaCuentas", () => ({ useSaldosCuentas: () => saldos }));
vi.mock("@/features/tesoreria/hooks/useTraspasos", () => ({
  useRegistrarTraspaso: () => ({ mutate: registrar, isPending: false }),
}));
vi.mock("@/features/catalogos/hooks/useTcDofPorFecha", () => ({ useTcDofPorFecha: () => ({ data: null }) }));
vi.mock("@/components/shared/FormDialogShell", () => ({
  FormDialogShell: ({ children, footer, onSubmit, open }: {
    children: ReactNode; footer: ReactNode; onSubmit: FormEventHandler; open: boolean;
  }) => open ? <form aria-label="Traspaso" onSubmit={onSubmit}>{children}{footer}</form> : null,
}));
vi.mock("@/components/shared/FormDialogFooter", () => ({
  FormDialogFooter: ({ disabled }: { disabled: boolean }) => <button type="submit" disabled={disabled}>Registrar traspaso</button>,
}));
vi.mock("../TraspasoCuentaSelect", () => ({
  TraspasoCuentaSelect: ({ label, value, onChange, cuentas }: {
    label: string; value: string; onChange: (v: string) => void; cuentas: Tables<"cuentas_bancarias">[];
  }) => <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">Selecciona</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.alias}</option>)}
  </select></label>,
}));
import { DialogTraspasoCuentas } from "../DialogTraspasoCuentas";

const cuenta = (id: string, corte: string): Tables<"cuentas_bancarias"> => ({
  id, organization_id: "org", alias: id, banco: "Banco", moneda: "MXN", activa: true,
  saldo_inicial: 1000, fecha_saldo_inicial: corte, numero_cuenta: "", clabe: "", notas: "",
  created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z", deleted_at: null, deleted_by: null,
});
const cuentas = [cuenta("origen", "2026-10-01"), cuenta("destino", "2026-10-03"), cuenta("nueva", "2026-10-04")];
const props = { open: true, onOpenChange: vi.fn(), cuentas };
function preparar() {
  const rendered = render(<DialogTraspasoCuentas {...props} />);
  fireEvent.change(screen.getByLabelText("Cuenta origen"), { target: { value: "origen" } });
  fireEvent.change(screen.getByLabelText("Cuenta destino"), { target: { value: "destino" } });
  fireEvent.input(screen.getByLabelText("Monto transferido"), { target: { value: "20" } });
  return rendered;
}
function fecha(texto: string) {
  const input = screen.getByLabelText("Fecha");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: texto } });
  fireEvent.blur(input);
}
const confirmar = () => screen.getByRole("button", { name: "Registrar traspaso" });

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-04T18:00:00Z"));
  registrar.mockClear(); saldos.refetch.mockClear(); props.onOpenChange.mockClear();
  Object.assign(saldos, { data: datos(), isLoading: false, isFetching: false, isError: false, isPlaceholderData: false });
  org.organizationId = "org";
});
afterEach(() => { vi.runOnlyPendingTimers(); vi.useRealTimers(); });

describe("49 · traspaso antes del corte bloqueado en el formulario", () => {
  it("muestra ambos cortes y la fecha mínima; una fecha anterior no previsualiza ni envía", () => {
    preparar();
    expect(screen.getByText("Corte de cuenta origen: 01/10/2026.")).toBeInTheDocument();
    expect(screen.getByText("Corte de cuenta destino: 03/10/2026.")).toBeInTheDocument();
    expect(screen.getByText("Fecha mínima permitida: 03/10/2026 (inclusive).")).toBeInTheDocument();
    fecha("02/10/2026");
    expect(confirmar()).toBeDisabled();
    expect(screen.getByLabelText("Fecha")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText(/Saldo proyectado después/)).not.toBeInTheDocument();
    fireEvent.submit(screen.getByRole("form", { name: "Traspaso" }));
    fireEvent.submit(screen.getByRole("form", { name: "Traspaso" }));
    expect(registrar).not.toHaveBeenCalled();
    fecha("03/10/2026");
    expect(confirmar()).toBeEnabled();
    expect(screen.getByText(/Saldo proyectado después/)).toBeInTheDocument();
    fireEvent.click(confirmar());
    expect(registrar).toHaveBeenCalledWith(expect.objectContaining({ fecha: "2026-10-03", montoOrigen: 20 }), expect.anything());
  });
  it.each(["Cuenta origen", "Cuenta destino"])("revalida la fecha capturada al cambiar %s", (label) => {
    preparar(); fecha("03/10/2026");
    expect(confirmar()).toBeEnabled();
    fireEvent.change(screen.getByLabelText(label), { target: { value: "nueva" } });
    expect(confirmar()).toBeDisabled();
    expect(screen.getByText("Fecha mínima permitida: 04/10/2026 (inclusive).")).toBeInTheDocument();
    expect(screen.getAllByText(/igual o posterior al 04\/10\/2026/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Saldo proyectado después/)).not.toBeInTheDocument();
    fireEvent.submit(screen.getByRole("form", { name: "Traspaso" }));
    expect(registrar).not.toHaveBeenCalled();
    fecha("04/10/2026");
    expect(confirmar()).toBeEnabled();
  });
  it("revalida si una actualización de datos cambia el corte y al reabrir limpia la captura", () => {
    const rendered = preparar(); fecha("03/10/2026");
    rendered.rerender(<DialogTraspasoCuentas {...props} cuentas={[cuentas[0], { ...cuentas[1], fecha_saldo_inicial: "2026-10-04" }]} />);
    expect(confirmar()).toBeDisabled();
    rendered.rerender(<DialogTraspasoCuentas {...props} open={false} />);
    rendered.rerender(<DialogTraspasoCuentas {...props} />);
    expect(screen.getByLabelText("Cuenta origen")).toHaveValue("");
    expect(screen.getByLabelText("Fecha")).toHaveValue("04/10/2026");
    expect(confirmar()).toBeDisabled();
    expect(registrar).not.toHaveBeenCalled();
  });
});

describe("AE · saldo de origen al registrar el traspaso", () => {
  const actualizar = () => fireEvent.click(screen.getByRole("button", { name: "Actualizar saldo" }));
  const comision = () => fireEvent.input(screen.getByLabelText(/Comisión bancaria/), { target: { value: "0.01" } });
  function exigirBloqueo() {
    expect(confirmar()).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Traspaso" }));
    expect(registrar).not.toHaveBeenCalled();
  }

  it("bloquea un centavo de comisión sobre el saldo, incluso tras fallar la actualización", () => {
    const vista = preparar();
    expect(confirmar()).toBeEnabled();
    comision();
    expect(screen.getByText(/Saldo proyectado después/)).toHaveTextContent("MXN -0.01");
    expect(screen.getByRole("alert")).toHaveTextContent("Saldo insuficiente");
    exigirBloqueo();
    actualizar();
    expect(saldos.refetch).toHaveBeenCalledOnce();
    saldos.isFetching = true;
    vista.rerender(<DialogTraspasoCuentas {...props} />);
    expect(screen.getByRole("status")).toHaveTextContent("Consultando el saldo");
    exigirBloqueo();
    saldos.isFetching = false; saldos.isError = true;
    vista.rerender(<DialogTraspasoCuentas {...props} />);
    expect(screen.getByText(/Último saldo conocido/)).toHaveTextContent("MXN 20.00");
    exigirBloqueo();
    actualizar();
    saldos.isError = false; saldos.data = datos(20.01);
    vista.rerender(<DialogTraspasoCuentas {...props} />);
    expect(screen.getByText(/Saldo proyectado después/)).toHaveTextContent("MXN 0.00");
    expect(confirmar()).toBeEnabled();
    expect(registrar).not.toHaveBeenCalled();
    fireEvent.click(confirmar());
    expect(registrar).toHaveBeenCalledWith(expect.objectContaining({ montoOrigen: 20, comision: 0.01 }), expect.anything());
  });

  it("valida el cargo en la moneda de origen y conserva la llave al reintentar el mismo contenido", () => {
    const vista = preparar();
    vista.rerender(<DialogTraspasoCuentas {...props} cuentas={[cuentas[0], { ...cuentas[1], moneda: "USD" }]} />);
    fireEvent.input(screen.getByLabelText(/Tipo de cambio/), { target: { value: "20" } });
    expect(screen.getByText("USD 1.00")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Concepto"), { target: { value: "Prueba" } });
    fireEvent.change(screen.getByLabelText("Referencia"), { target: { value: "AE" } });
    comision();
    exigirBloqueo();
    fireEvent.input(screen.getByLabelText("Monto transferido"), { target: { value: "19.99" } });
    fireEvent.click(confirmar());
    actualizar();
    fireEvent.click(confirmar());
    expect(registrar).toHaveBeenCalledTimes(2);
    const [inicial, reintento] = registrar.mock.calls;
    expect(inicial[0]).toMatchObject({ tipoCambio: 0.05, montoOrigen: 19.99, comision: 0.01,
      concepto: "Prueba", referencia: "AE", clientRequestId: expect.any(String) });
    expect(reintento[0].clientRequestId).toBe(inicial[0].clientRequestId);
    reintento[1].onSuccess();
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("recalcula al cambiar de origen y descarta las cuentas de otra organización", () => {
    saldos.data = datos(19.99);
    const vista = preparar();
    exigirBloqueo();
    fireEvent.change(screen.getByLabelText("Cuenta origen"), { target: { value: "nueva" } });
    expect(confirmar()).toBeEnabled();
    org.organizationId = "otra";
    vista.rerender(<DialogTraspasoCuentas {...props} />);
    expect(screen.queryByText(/Saldo actual de la cuenta/)).not.toBeInTheDocument();
    exigirBloqueo();
  });

  it.each(["isLoading", "isFetching", "isPlaceholderData"] as const)("espera durante %s aunque haya datos previos", (campo) => {
    saldos[campo] = true;
    preparar();
    expect(screen.queryByText(/Saldo proyectado después/)).not.toBeInTheDocument();
    exigirBloqueo();
  });

  it.each([[], [{ id: "origen", moneda: "USD", saldo: 100 }], datos(NaN)].map((data) => ({ data })))(
    "no usa saldos ausentes, de otra moneda o no finitos", ({ data }) => {
      saldos.data = data;
      preparar();
      expect(screen.getByRole("alert")).toHaveTextContent("Saldo no disponible");
      exigirBloqueo();
      actualizar();
      expect(saldos.refetch).toHaveBeenCalledOnce();
    },
  );

  it("si falla la primera lectura, avisa y deja al servidor validar sin inventar saldo cero", () => {
    saldos.isError = true; saldos.data = undefined;
    preparar();
    expect(screen.getByRole("alert")).toHaveTextContent("Se verificará al registrar");
    expect(screen.queryByText(/Saldo proyectado después/)).not.toBeInTheDocument();
    fireEvent.click(confirmar());
    expect(registrar).toHaveBeenCalledOnce();
  });
});
