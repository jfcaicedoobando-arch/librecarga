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
  expect(screen.getByLabelText("Periodo")).toHaveValue("10/2026");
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

it("distingue el inicio del intercambio, el corte a mitad de mes y la baja posterior", async () => {
  rpc.mockResolvedValueOnce({
    data: {
      ...bandeja,
      inicioIntercambio: "2026-01-01",
      corte: "2026-10-05",
      aperturas: [
        { desde: "2026-10-01", compararDesde: fecha, aperturaPdf: 30, banco: 100, auxiliar: 100 },
        { desde: "2026-10-16", banco: 125, auxiliar: 125, alCorte: 145 },
      ],
    },
  });
  mostrar();
  expect(await screen.findByText(/Inicio del intercambio con LibrePaq/)).toHaveTextContent("2026-01-01");
  expect(screen.getByText(/Inicio operativo de esta cuenta/)).toHaveTextContent(fecha);
  expect(screen.getByText(/El PDF comienza/)).toHaveTextContent("USD 30.00");
  expect(screen.getByText(/Apertura al 2026-10-05/)).toHaveTextContent("USD 100.00");
  expect(screen.getByRole("alert")).toHaveTextContent("USD 145.00");
  expect(screen.getByLabelText("Incluir A-100")).toBeEnabled();
});

it("protege la evidencia previa en lote y detalle y permite documentar traspasos", async () => {
  rpc.mockResolvedValueOnce({ data: { ...bandeja, corte: "2026-10-06" } });
  mostrar();
  await detalle();
  expect(screen.queryByLabelText("Incluir A-100")).toBeNull();
  expect(boton(/Confirmar selección/)).toBeDisabled();
  expect(screen.getByLabelText(/Operación histórica/)).toBeChecked();
  expect(screen.getByLabelText(/Operación histórica/)).toBeDisabled();
  expect(screen.getByText(/Si el cobro está sin cuenta/)).toHaveTextContent("Evita registrar otro abono");
  expect(screen.queryByText(/Confirmar distribución/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Naturaleza"), { target: { value: "Traspaso" } });
  expect(await screen.findByLabelText(/Contraparte del traspaso/)).toBeInTheDocument();
});

it.each([40, 100])("advierte la baja de un vínculo por %s y reserva el importe hasta la reversión", async importe => {
  const vinculo = { id: "aplicacion", movimiento: "baja", importe, motivo: "Cruce previo" };
  const registro = {
    ...vinculo, fecha, referencia: "A-100", baja: "2026-11-06", autor: "persona",
    creado: "2026-10-06T10:30:00Z", reverso: null, cobros: [],
  };
  rpc.mockResolvedValueOnce({ data: { ...bandeja, filas: [
    { ...linea, vinculos: [vinculo], historial: [registro] },
    { ...linea, id: "otra", referencia: "A-200" },
  ] } });
  mostrar();
  expect(await screen.findByRole("alert")).toHaveTextContent("El importe continúa reservado");
  fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "Revisar baja" } });
  expect(screen.getByText("1 línea · USD")).toBeVisible();
  expect(screen.queryByLabelText("Incluir A-100")).toBeNull();
  await detalle();
  expect(screen.getByText(/Un apunte vinculado se dio de baja el 2026-11-06/)).toBeVisible();
  expect(screen.queryByText(/Confirmar distribución/)).toBeNull();
  expect(boton(/Revertir con justificación/)).toBeDisabled();
  motivo();
  expect(boton(/Revertir con justificación/)).toBeEnabled();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("al marcar una línea como histórica oculta el reparto y guarda solo la clasificación justificada", async () => {
  mostrar();
  await detalle();
  const marcar = screen.getByLabelText(/Operación histórica/);
  expect(marcar).toBeEnabled();
  expect(boton(/Confirmar distribución/)).toBeInTheDocument();
  fireEvent.click(marcar);
  expect(marcar).toBeChecked();
  expect(screen.queryByRole("button", { name: /Confirmar distribución/ })).toBeNull();
  expect(boton(/Guardar clasificación/)).toBeDisabled();
  expect(rpc).toHaveBeenCalledTimes(1);
  motivo();
  fireEvent.click(boton(/Guardar clasificación/));
  await screen.findByText("Revisión guardada.");
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_accion: "clasificar",
    p_datos: { linea: "l", historica: true, detalle: "Orden revisada" },
  });
});

it("omite apuntes anteriores del reparto aunque el movimiento bancario sea posterior", async () => {
  rpc.mockResolvedValueOnce({
    data: { ...bandeja, movimientos: [{ ...apunte, fecha: "2026-09-30" }] },
  });
  mostrar();
  await detalle();
  expect(screen.getByText(/Sin apuntes disponibles/)).toBeInTheDocument();
  expect(screen.queryByRole("spinbutton")).toBeNull();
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

it("reintenta únicamente los movimientos del periodo y la cuenta que fallaron", async () => {
  rpc.mockRejectedValueOnce(new Error("503"));
  mostrar();
  expect(await screen.findByRole("alert")).toHaveTextContent("consultar los movimientos");
  fireEvent.click(boton(/Reintentar consulta de movimientos/));
  expect(await screen.findByLabelText("Incluir A-100")).toBeEnabled();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  expect(rpc).toHaveBeenLastCalledWith("banco_operar", {
    p_accion: "revisar", p_cuenta: "c", p_datos: { inicio: "2026-10-01", fin: "2026-10-31" },
  });
});

it("cambiar de filtro cierra el editor, la descarga y el lote aunque se regrese al filtro anterior", async () => {
  mostrar();
  await detalle();
  motivo();
  fireEvent.click(boton(/Seleccionar exactas/));
  expect(boton(/Guardar clasificación/)).toBeEnabled();
  expect(boton(/Confirmar selección/)).toBeEnabled();
  for (const filtro of ["Histórica", ""]) {
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: filtro } });
    expect(screen.queryByText(/Guardar clasificación/)).toBeNull();
    expect(screen.queryByText(/Descargar original/)).toBeNull();
    expect(boton(/Confirmar selección/)).toBeDisabled();
  }
  expect(screen.getByLabelText("Incluir A-100")).not.toBeChecked();
  expect(rpc).toHaveBeenCalledTimes(1);
});
