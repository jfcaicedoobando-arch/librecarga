import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { BandejaEvidencia } from "../BandejaEvidencia";

const rpc = vi.hoisted(() => vi.fn());
const consultarAuxiliar = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
vi.mock("../../services/estadoCuenta", () => ({ fetchEstadoCuentaBancario: consultarAuxiliar }));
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

function mostrar(lineaInicial?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <BandejaEvidencia cuenta="c" periodo="2026-10" linea={lineaInicial} />
    </QueryClientProvider>,
  );
}
const detalle = async () => fireEvent.click(await screen.findByRole("button", { name: /^Detalle del / }));
const boton = (nombre: RegExp) => screen.getByRole("button", { name: nombre });
const motivo = () =>
  fireEvent.change(screen.getByLabelText(/Justificación/), { target: { value: "Orden revisada" } });
const elegir = async (etiqueta: string | RegExp, opcion: string | RegExp) => {
  fireEvent.keyDown(screen.getByLabelText(etiqueta), { key: "ArrowDown" });
  fireEvent.keyDown(await screen.findByRole("option", { name: opcion }), { key: "Enter" });
};
beforeEach(() => {
  consultarAuxiliar.mockReset().mockResolvedValue({ cuenta_id: "c", movimientos: [] });
  rpc.mockReset().mockImplementation((_fn, p) => {
    if (p.p_accion === "revisar") return { data: bandeja };
    if (p.p_accion === "contrapartes") return { data: [contraparte] };
    return { data: { ok: true } };
  });
});

it("presenta empates sin elegir, protege el remanente y mantiene la justificación obligatoria", async () => {
  const segundo = { ...apunte, id: "m2", concepto: "Otro depósito" };
  rpc.mockResolvedValueOnce({ data: { ...bandeja, movimientos: [apunte, segundo] } });
  mostrar(linea.id);
  expect(await screen.findByText(/Misma fecha e importe disponible · 2/)).toBeVisible();
  const opciones = screen.getAllByRole("button", { name: /Aplicar USD 100\.00/ });
  expect(opciones).toHaveLength(2);
  expect(opciones[1]).toHaveAccessibleName(/Otro depósito/);
  for (const campo of screen.getAllByRole("spinbutton")) expect(campo).toHaveValue(null);
  fireEvent.click(opciones[1]);
  expect(boton(/Vincular abono/)).toBeDisabled();
  expect(screen.getByText(/Escribe la justificación/)).toBeVisible();
  fireEvent.click(boton(/Ir a la justificación/));
  expect(screen.getByLabelText(/Justificación/)).toHaveFocus();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("resume la apertura solo si el auxiliar y el banco coinciden y conserva las fechas", async () => {
  rpc.mockResolvedValueOnce({ data: { ...bandeja, aperturas: [{ desde: fecha, banco: 8, auxiliar: 8 }] } });
  mostrar();
  const resumen = await screen.findByText(/Apertura sin diferencia/);
  expect(screen.getByText(/Apertura al 05/)).not.toBeVisible();
  fireEvent.click(resumen);
  expect(screen.getByText(/Apertura al 05/)).toBeVisible();
});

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

it("oculta el detalle y sus acciones mientras el periodo capturado es inválido", async () => {
  mostrar(linea.id);
  await screen.findByRole("region", { name: "Detalle de la línea bancaria" });
  const periodo = screen.getByRole("textbox", { name: "Periodo" });
  fireEvent.change(periodo, { target: { value: "13/2026" } });
  fireEvent.blur(periodo);
  expect(periodo).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByRole("region", { name: "Detalle de la línea bancaria" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Confirmar (selección|distribución)/ })).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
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
  expect(await screen.findByText(/Inicio del intercambio con LibrePaq/)).toHaveTextContent("01/01/2026");
  expect(screen.getByText(/Inicio operativo de esta cuenta/)).toHaveTextContent("05/10/2026");
  expect(screen.getByText(/El PDF comienza/)).toHaveTextContent("USD 30.00");
  expect(screen.getByText(/Apertura al 05\/10\/2026/)).toHaveTextContent("USD 100.00");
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
  expect(screen.getByText(/Incluido en la apertura del 06\/10\/2026/)).toHaveTextContent("sin registrar otro abono");
  expect(screen.queryByText(/Confirmar distribución/)).toBeNull();
  await elegir("Naturaleza", "Traspaso");
  expect(screen.getByText(/Documenta el traspaso entre estados/)).toBeVisible();
  expect(await screen.findByLabelText(/Contraparte del traspaso/)).toBeInTheDocument();
});

it("recupera una aclaración de apertura en ambos filtros sin permitir aplicar otra vez", async () => {
  const nota = "Confirmar ordenante y factura con el soporte bancario";
  const revision = { naturaleza: "Cobro", soporte: "CFDI", detalle: nota, aclaracion: true };
  const vinculo = { id: "v", movimiento: "m", importe: 100, motivo: "Cruce" };
  rpc.mockResolvedValueOnce({ data: { ...bandeja, corte: "2026-10-06", filas: [
    { ...linea, revision }, { ...linea, id: "b", referencia: "B-200" },
    { ...linea, id: "c", referencia: "C-300", fecha: "2026-10-07", vinculos: [vinculo] },
  ] } });
  mostrar();
  expect(await screen.findByText("Aclaraciones · 1")).toBeVisible();
  expect(screen.getByText("Por aplicar al PDF del mes · 0 de 3")).toBeVisible();
  await elegir("Estado", "Histórica");
  expect(screen.getAllByText("Detalle")).toHaveLength(2);
  expect(screen.getByText("En aclaración")).toBeVisible();
  await elegir("Estado", "Aclaración");
  expect(screen.getByText("A-100")).toBeVisible();
  expect(screen.getByText("Histórica")).toBeVisible();
  expect(boton(/Seleccionar exactas/)).toBeDisabled();
  await detalle();
  expect(screen.queryByText(/Para aplicar/)).toBeNull();
  expect(screen.getByLabelText("En aclaración")).toBeChecked();
  expect(boton(/Guardar aclaración/)).toBeEnabled();
  fireEvent.click(boton(/Ampliar nota/));
  expect(screen.getByLabelText(/Justificación/)).toHaveAttribute("rows", "15");
  fireEvent.click(boton(/Reducir nota/));
  expect(screen.getByLabelText(/Justificación/)).toHaveValue(nota);
  await elegir("Estado", "Pendiente");
  expect(screen.getByText("Sin líneas con este filtro.")).toBeVisible();
  fireEvent.click(boton(/Limpiar filtro/));
  expect(screen.getAllByText("Detalle")).toHaveLength(3);
  expect(rpc).toHaveBeenCalledTimes(1);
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
  await elegir("Estado", "Revisar baja");
  expect(screen.getByText("1 línea · USD")).toBeVisible();
  expect(screen.queryByLabelText("Incluir A-100")).toBeNull();
  await detalle();
  expect(screen.getByText(/Un apunte vinculado se dio de baja el 06\/11\/2026/)).toBeVisible();
  expect(screen.queryByText(/Confirmar distribución/)).toBeNull();
  expect(boton(/Seleccionar exactas/)).toBeDisabled();
  fireEvent.click(boton(/Revertir vínculo/));
  expect(boton(/Confirmar reversión/)).toBeDisabled();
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
  await screen.findByText("Clasificación guardada.");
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
  await elegir("Naturaleza", "Traspaso");
  await screen.findByLabelText(/Contraparte del traspaso/);
  await elegir(/Contraparte del traspaso/, /BBVA MXN/);
  motivo();
  expect(boton(/Relacionar ambos/)).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Tipo de cambio documentado/), { target: { value: "20" } });
  fireEvent.click(boton(/Relacionar ambos/));
  await screen.findByText("Traspaso relacionado.");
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
  expect(screen.getByRole("cell", { name: "Histórica" })).toBeInTheDocument();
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

it("precarga sin escribir y conserva el detalle del vínculo confirmado", async () => {
  const cargo = { ...linea, importe: -100, revision: {
    naturaleza: "Gasto", soporte: "CFDI", detalle: "CFDI cotejado", aclaracion: false,
  } };
  const pago = { ...apunte, importe: -100, concepto: "Pago prov. QA-01", referencia: "" };
  const vinculo = { id: "vinculo1", movimiento: pago.id, importe: 100, motivo: "CFDI cotejado" };
  rpc.mockResolvedValueOnce({ data: { ...bandeja, filas: [cargo], movimientos: [pago] } })
    .mockResolvedValueOnce({ data: { ok: true } })
    .mockResolvedValueOnce({ data: { ...bandeja, movimientos: [], filas: [{
      ...cargo, versionLinea: "l2", vinculos: [vinculo], historial: [{
        ...vinculo, fecha, referencia: null, autor: "persona", creado: "2026-10-05T10:00:00Z", reverso: null, cobros: [],
      }],
    }] } });
  consultarAuxiliar.mockResolvedValue({ cuenta_id: "c", movimientos: [pago] });

  mostrar(cargo.id);
  expect(await screen.findByRole("region", { name: "Detalle de la línea bancaria" })).toHaveFocus();
  fireEvent.click(boton(/Aplicar USD 100.00/));
  expect(screen.getByRole("spinbutton")).toHaveValue(100);
  expect(screen.getByText("Por aplicar USD 0.00")).toBeVisible();
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(boton(/Vincular cargo por USD 100.00/));
  await screen.findByText("Cruce bancario confirmado.");
  expect(screen.getByText("Aplicado USD 100.00 · Pendiente USD 0.00")).toBeVisible();
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_accion: "confirmar",
    p_datos: { modo: "remesa", partidas: [{ linea: cargo.id, movimiento: pago.id, importe: 100 }] },
  });
  expect(screen.getByText("Vínculo bancario confirmado en LibreCarga")).toBeVisible();
  expect(screen.getByLabelText(/Justificación/)).not.toBeVisible();
  fireEvent.click(screen.getByText("Revisar clasificación y soporte"));
  expect(screen.getByLabelText(/Justificación/)).toBeVisible();
  fireEvent.click(screen.getByText("Historial del vínculo"));
  expect(await screen.findByText(/Pago prov. QA-01/)).toBeVisible();
  expect(consultarAuxiliar).toHaveBeenCalledWith("c", fecha, fecha);
  expect(consultarAuxiliar).toHaveBeenCalledTimes(1);
  fireEvent.click(boton(/Cerrar detalle/));
  expect(boton(/^Detalle del .*A-100$/)).toHaveFocus();
});

it("el enlace a una línea ausente conserva la bandeja sin preparar un cruce", async () => {
  mostrar("linea-de-otra-cuenta");
  expect(await screen.findByRole("button", { name: /^Detalle del / })).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("region", { name: "Detalle de la línea bancaria" })).toBeNull();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("banco_operar", {
    p_accion: "revisar", p_cuenta: "c", p_datos: { inicio: "2026-10-01", fin: "2026-10-31" },
  });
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
  fireEvent.click(screen.getByText("Historial del vínculo"));
  const pMatch = (re: RegExp) => (_: string, el: Element | null) => el?.tagName === "P" && re.test(el.textContent ?? "");
  expect(screen.getByText(pMatch(/Vínculo vinculo1/))).toHaveTextContent(/USD 100.00/);
  expect(screen.getAllByText(pMatch(/usuario persona1/))).toHaveLength(2);
  expect(screen.getByText(pMatch(/Reversión de vinculo1/))).toBeInTheDocument();
  expect(screen.getByText(/Pago 05\/10\/2026 · REP Timbrado/)).toHaveTextContent(/timbrado .*nov|timbrado .*11/i);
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
  expect(screen.getByText(/Contraparte en BBVA MXN/)).toHaveTextContent("20.00000000 MXN por USD");
  const separar = boton(/Separar traspaso/);
  expect(separar).toBeDisabled();
  motivo();
  fireEvent.click(separar);
  await screen.findByText("Traspaso separado.");
  expect(rpc.mock.calls[1][1]).toMatchObject({
    p_cuenta: "c", p_accion: "separar",
    p_datos: { linea: "l", versionLinea: "l1", contraparte: "otra", detalle: "Orden revisada" },
  });
});

it("permite consultar de nuevo las contrapartes sin escribir cuando no hay candidatas", async () => {
  mostrar();
  await detalle();
  rpc.mockResolvedValueOnce({ error: { message: "LC_BANCO_REVISAR" } }).mockResolvedValueOnce({ data: [] });
  await elegir("Naturaleza", "Traspaso");
  fireEvent.click(await screen.findByRole("button", { name: "Volver a consultar contrapartes" }));
  await screen.findByText(/Sin contraparte disponible/);
  expect(screen.queryByText("Relacionar ambos movimientos")).toBeNull();
  expect(rpc.mock.calls.map(([, p]) => p.p_accion)).toEqual(["revisar", "contrapartes", "contrapartes"]);
});

it("reintenta únicamente los movimientos del periodo y la cuenta que fallaron", async () => {
  rpc.mockRejectedValueOnce(new Error("503"));
  mostrar();
  expect(await screen.findByRole("alert")).toHaveTextContent("consultar los movimientos");
  fireEvent.click(boton(/^Reintentar$/));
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
  for (const filtro of ["Histórica", "Todos"]) {
    await elegir("Estado", filtro);
    expect(screen.queryByText(/Guardar clasificación/)).toBeNull();
    expect(screen.queryByText(/Descargar original/)).toBeNull();
    expect(boton(/Confirmar selección/)).toBeDisabled();
  }
  expect(screen.getByLabelText("Incluir A-100")).not.toBeChecked();
  expect(rpc).toHaveBeenCalledTimes(1);
});
