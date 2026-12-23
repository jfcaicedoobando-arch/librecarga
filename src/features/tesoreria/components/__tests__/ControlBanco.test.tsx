import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BandejaEvidencia } from "../BandejaEvidencia";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifyError: vi.fn() }));
const fecha = "2026-10-05";
const datos = { fecha, concepto: "Entrada local", referencia: "A-100", importe: 100 };
const apunte = { ...datos, id: "m", aplicado: 0, version: "v1", versionSaldo: "s1", repeticiones: 1 };
const linea = {
  ...datos,
  id: "l",
  archivo: "qa.pdf",
  saldo: null,
  ocurrencia: 1,
  versionLinea: "l1",
  revision: null,
  vinculos: [],
};
const bandeja = {
  moneda: "USD",
  corte: "2026-10-01",
  cierre: null,
  filas: [linea],
  movimientos: [apunte],
  aperturas: [{ desde: "2026-10-01", banco: 124.6, auxiliar: 100 }],
};
const contraparte = {
  ...datos,
  id: "otra",
  versionLinea: "l2",
  moneda: "MXN",
  importe: -2000,
  cuenta: "BBVA MXN",
};

function mostrar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <BandejaEvidencia cuenta="c" />
    </QueryClientProvider>,
  );
}
const detalle = async () => fireEvent.click(await screen.findByRole("button", { name: "Detalle" }));
const boton = (nombre: RegExp) => screen.getByRole("button", { name: nombre });
const motivo = () =>
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Orden revisada" } });
beforeEach(() => {
  window.history.replaceState({}, "", "/?mes=2026-10");
  rpc.mockReset().mockImplementation((_fn, p) => {
    if (p.p_accion === "revisar") return { data: bandeja };
    if (p.p_accion === "contrapartes") return { data: [contraparte] };
    return { data: { ok: true } };
  });
});
afterEach(() => window.history.replaceState({}, "", "/"));

it("abre el periodo indicado y muestra la diferencia de apertura sin registrar movimientos", async () => {
  mostrar();
  expect(await screen.findByText(/diferencia banco menos auxiliar USD 24.60/)).toBeInTheDocument();
  expect(screen.getByLabelText("Periodo")).toHaveValue("2026-10");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("banco_operar", {
    p_accion: "revisar",
    p_cuenta: "c",
    p_datos: { inicio: "2026-10-01", fin: "2026-10-31" },
  });
});

it("una coincidencia ya aplicada en otro renglón invalida el lote", async () => {
  rpc.mockResolvedValueOnce({ data: { ...bandeja, movimientos: [{ ...apunte, repeticiones: 2 }] } });
  mostrar();
  await detalle();
  expect(screen.queryByLabelText("Incluir A-100")).toBeNull();
  expect(boton(/Confirmar selección/)).toBeDisabled();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("la confirmación incluye versiones de ambos saldos y explica un cambio tardío", async () => {
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Seleccionar exactas" }));
  expect(rpc).toHaveBeenCalledTimes(1);
  rpc.mockResolvedValueOnce({ error: { message: "LC_BANCO_REVISAR" } });
  fireEvent.click(boton(/Confirmar selección/));
  await screen.findByText(/Cambió la línea, la referencia o el saldo disponible/);
  expect(rpc.mock.calls[1][1].p_datos.partidas[0]).toMatchObject({ versionSaldo: "s1", versionLinea: "l1" });
  expect(boton(/Confirmar selección/)).toBeDisabled();
});

it("ofrece traspaso entre dos cuentas y exige tipo de cambio con USD", async () => {
  mostrar();
  await detalle();
  fireEvent.change(screen.getByLabelText("Naturaleza"), { target: { value: "Traspaso" } });
  const otra = await screen.findByLabelText(/Contraparte del traspaso/);
  fireEvent.change(otra, { target: { value: "otral2" } });
  motivo();
  expect(boton(/Relacionar ambos/)).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Tipo de cambio documentado/), { target: { value: "20" } });
  fireEvent.click(boton(/Relacionar ambos/));
  await screen.findByText("Revisión guardada.");
  expect(rpc.mock.calls[2][1]).toMatchObject({
    p_accion: "traspasar",
    p_datos: { linea: "l", versionLinea: "l1", contraparte: "otra", versionOtra: "l2", tipoCambio: 20 },
  });
});

it("la marca histórica conserva el control en LibrePaq y excluye el detalle del lote", async () => {
  rpc.mockResolvedValueOnce({
    data: {
      ...bandeja,
      filas: [
        {
          ...linea,
          revision: {
            naturaleza: "Costo",
            soporte: "Invoice extranjera",
            detalle: "Previa",
            aclaracion: false,
            historica: true,
          },
        },
      ],
    },
  });
  mostrar();
  await detalle();
  expect(screen.getAllByText("Histórica")).toHaveLength(2);
  expect(screen.queryByLabelText("Incluir A-100")).toBeNull();
  expect(screen.queryByText(/Confirmar distribución/)).toBeNull();
  expect(screen.getByText(/sin duplicarlo/)).toBeInTheDocument();
});

it("exige centavos y no oculta el residual de una distribución parcial", async () => {
  mostrar();
  await detalle();
  motivo();
  const campo = screen.getByRole("spinbutton");
  fireEvent.change(campo, { target: { value: "50.003" } });
  expect(boton(/Confirmar distribución/)).toBeDisabled();
  fireEvent.change(campo, { target: { value: "50.01" } });
  expect(screen.getByText(/Por aplicar USD 49.99/)).toBeInTheDocument();
  expect(boton(/Confirmar distribución/)).toBeEnabled();
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
});

it("comprueba el historial, la fecha de cobro y la emisión del REP en el mes posterior", async () => {
  const registro = {
    id: "vinculo1", movimiento: "m", importe: 100, motivo: "Cobro cotejado", fecha, referencia: "F-300",
    autor: "persona1", creado: "2026-11-06T12:30:00Z", reverso: null,
    cobros: [{ fechaPago: "2026-10-05", estadoRep: "Timbrado", timbrado: "2026-11-02T18:30:00Z" }],
  };
  const reverso = {
    ...registro, id: "reverso2", reverso: "vinculo1", motivo: "Corrección documentada",
    cobros: [{ fechaPago: "2026-10-05", estadoRep: "Pendiente", timbrado: null }],
  };
  rpc.mockResolvedValueOnce({ data: { ...bandeja, filas: [{ ...linea, historial: [registro, reverso] }] } });
  mostrar();
  await detalle();
  fireEvent.click(screen.getByText("Vínculos, reversiones y REP"));
  expect(screen.getByText(/Vínculo vinculo1/)).toHaveTextContent(/usuario persona1/);
  expect(screen.getByText(/Reversión de vinculo1/)).toBeInTheDocument();
  expect(screen.getByText(/Pago 2026-10-05 · REP Timbrado/)).toHaveTextContent(/timbrado .*nov|timbrado .*11/i);
  expect(screen.getByText(/REP Pendiente/)).toHaveTextContent(/sin fecha de timbrado/);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("pide motivo distinto para separar un traspaso e identifica la orden y ambas cuentas", async () => {
  const revision = {
    naturaleza: "Traspaso", soporte: "Orden bancaria", aclaracion: false, detalle: "Orden inicial",
    contraparte: "otra", otraCuenta: "BBVA MXN", otraMoneda: "MXN", otroImporte: -2000,
    otraFecha: fecha, tipo_cambio: 20,
  };
  rpc.mockResolvedValueOnce({ data: { ...bandeja, filas: [{ ...linea, revision }] } });
  mostrar();
  await detalle();
  expect(screen.getByText(/Contraparte en BBVA MXN/)).toHaveTextContent("20 MXN por USD");
  const separar = boton(/Separar traspaso/);
  expect(separar).toBeDisabled();
  motivo();
  fireEvent.click(separar);
  await screen.findByText("Revisión guardada.");
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_cuenta: "c", p_accion: "separar",
    p_datos: { linea: "l", versionLinea: "l1", contraparte: "otra", detalle: "Orden revisada" },
  });
});

it("permite consultar de nuevo las contrapartes sin escribir cuando no hay candidatas", async () => {
  mostrar();
  await detalle();
  rpc.mockResolvedValueOnce({ error: { message: "LC_BANCO_REVISAR" } }).mockResolvedValueOnce({ data: [] });
  fireEvent.change(screen.getByLabelText("Naturaleza"), { target: { value: "Traspaso" } });
  fireEvent.click(await screen.findByRole("button", { name: "Volver a consultar contrapartes" }));
  await screen.findByText(/Sin contraparte disponible/);
  expect(screen.queryByText("Relacionar ambos movimientos")).toBeNull();
  expect(rpc.mock.calls.map(([, p]) => p.p_accion)).toEqual(["revisar", "contrapartes", "contrapartes"]);
});
