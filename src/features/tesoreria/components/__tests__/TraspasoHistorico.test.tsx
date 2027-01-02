import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import type { Linea } from "../../domain/evidencia";
import { comprobarPareja, type SeleccionFx, type VistaFx } from "../../domain/traspasoHistorico";
import { consultarFx, decidirFx, revisarFx } from "../../services/traspasoHistorico";
import { TraspasoHistorico } from "../TraspasoHistorico";
import { ResumenTraspasoHistorico } from "../ResumenTraspasoHistorico";
import { TraspasoDetalleContent } from "../TraspasoDetalleContent";

const mock = vi.hoisted(() => ({
  sesion: { role: "contador", organizationId: "org", userId: "u", generation: 1, assertCurrent: vi.fn(), isCurrent: vi.fn(() => true) },
  rpc: vi.fn(), editar: vi.fn(), notify: vi.fn(),
}));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => mock.sesion }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: mock.notify }));

const id = () => crypto.randomUUID();
const origen = { cuenta: id(), linea: id(), alias: "Banco MX", moneda: "MXN" as const, importe: 1840,
  statementId: id(), version: 2, saldo: 2000, proyectado: 160 };
const destino = { cuenta: id(), linea: id(), alias: "Banco US", moneda: "USD" as const, importe: 100,
  statementId: id(), version: 4, saldo: 50, proyectado: 150 };
const referencia = "E62-TRASPASO-DE-PRUEBA-123456789012345678901234567890";
const fecha = "2026-08-15";
const linea: Linea = { id: origen.linea, statementId: origen.statementId, version: 2, fecha, importe: -1840,
  archivo: "estado.pdf", referencia, concepto: "E62 TRASPASO ENTRE CUENTAS", ocurrencia: 1, revision: null, saldo: 160, vinculos: [] };
const op = { cuenta: origen.cuenta, linea, moneda: "MXN" };
const vista: VistaFx = { cuenta: op.cuenta, linea: linea.id, fecha, referencia, origen, destino, tipoCambio: 18.4,
  estado: "disponible", contraparte: destino.linea, version: "a".repeat(64) };
const motivo = "Se comprobó la operación en ambas cuentas.";
const propuesta = { id: id(), version: "b".repeat(64), estado: "pendiente", accion: "traspaso_historico" as const,
  resumen: { ...vista, motivo }, vence: "2027-01-01T18:00:00Z" };
const detalle = { ...vista, estado: "registrado" as const, version: "c".repeat(64), folio: "TR-0001", traspaso: id(),
  origen: { ...origen, movimiento: id(), pendiente: 0, saldo: 160, proyectado: 2000 },
  destino: { ...destino, movimiento: id(), pendiente: 0, saldo: 150, proyectado: 50 } };
const reversa = { ...detalle, version: "d".repeat(64), estado: "revertido",
  origen: { ...detalle.origen, pendiente: 1840, saldo: 2000 }, destino: { ...detalle.destino, pendiente: 100, saldo: 50 } };
const pares = (par: unknown) => ({ pares: [par], truncado: false });
const accion = (a: string, p: object) => ["fx_traspaso", { p_accion: a, p_datos: p }];
const destinos = { cuenta: op.cuenta, linea: linea.id, contraparte: destino.linea };
const responder = (data: unknown) => mock.rpc.mockResolvedValueOnce({ data });
const boton = (name: RegExp) => screen.getByRole("button", { name });
const abrir = (fx = false, cerrado = false, volverAMovimientos = vi.fn(), seleccion: SeleccionFx = op) => {
  const ruta = "/tesoreria/conciliacion?cuenta=" + seleccion.cuenta + "&mes=" + seleccion.linea.fecha.slice(0, 7) +
    "&linea=" + seleccion.linea.id + (fx ? "&fx=" + propuesta.id : "");
  const cliente = new QueryClient();
  render(<MemoryRouter initialEntries={[ruta]}><QueryClientProvider client={cliente}>
    <TraspasoHistorico {...seleccion} cerrado={cerrado} editar={mock.editar} volverAMovimientos={volverAMovimientos}
      soporte={<p>Soporte de prueba</p>}>
      {divisas => divisas ? "Sólo relación" : "Otros pagos"}
    </TraspasoHistorico>
  </QueryClientProvider></MemoryRouter>);
};
beforeEach(() => {
  mock.rpc.mockReset();
  mock.rpc.mockResolvedValue({ data: { pares: [], truncado: false } });
  mock.notify.mockClear();
  mock.sesion.isCurrent.mockReturnValue(true);
});

it("identifica cada saldo negativo sin duplicar la advertencia ni el importe completo", async () => {
  responder(pares(vista));
  responder({ ...vista, origen: { ...origen, saldo: 100, proyectado: -1740, pendiente: 1840 },
    destino: { ...destino, saldo: -180, proyectado: -80, pendiente: 100 },
    aviso: "El saldo del auxiliar quedará negativo. El banco ya ejecutó la operación. Revisa los ingresos pendientes." });
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar traspaso" }));
  const salida = await screen.findByText("Quedará en negativo");
  expect(salida.closest("div")).toHaveTextContent("Salida · Banco MX");
  expect(screen.getByText("Seguirá en negativo").closest("div")).toHaveTextContent("Entrada · Banco US");
  expect(screen.queryByText(/El saldo del auxiliar quedará/)).toBeNull();
  expect(screen.getByText(/sin enviar dinero/)).toBeVisible();
  expect(screen.getAllByText("Sin vincular")).toHaveLength(2);
  expect(screen.getByText("Soporte de prueba")).not.toBeVisible();
  expect(screen.getByText(referencia)).toBeVisible();
});

it("respeta el pendiente parcial y los ocho decimales sin alertar al recuperar saldo", () => {
  render(<ResumenTraspasoHistorico par={{ ...vista, tipoCambio: 17.24240196,
    destino: { ...destino, saldo: -50, proyectado: 50, pendiente: 55 } }} efecto="Tras registrar" />);
  expect(screen.getByText("17.24240196 MXN por USD")).toBeVisible();
  expect(screen.getByText("Pendiente de vincular · USD 55.00")).toBeVisible();
  expect(screen.queryByText(/en negativo/)).toBeNull();
});

it("prioriza el acuse y regresa a la bandeja sin iniciar otra operación", async () => {
  responder(pares(detalle));
  responder(detalle);
  const volver = vi.fn();
  abrir(false, false, volver);
  expect(await screen.findByText(/TR-0001 · Traspaso registrado/)).toBeVisible();
  const soporte = screen.getByText("Soporte de prueba");
  expect(soporte).not.toBeVisible();
  expect(screen.getByText("Revisar reversión")).not.toBeVisible();
  fireEvent.click(screen.getByText("Ver soporte e historial"));
  expect(soporte).toBeVisible();
  fireEvent.click(boton(/Volver a movimientos/));
  expect(volver).toHaveBeenCalledOnce();
  expect(mock.rpc).toHaveBeenCalledTimes(2);
});

it("compara los dos saldos, exige revisión y conserva la referencia completa al registrar con importe fijo", async () => {
  responder(pares(vista));
  responder({ ...vista, aviso: "Aviso de saldo" });
  responder(detalle);
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar traspaso" }));
  expect(await screen.findByText("Aviso de saldo")).toBeVisible();
  expect(screen.getByText(referencia)).toBeVisible();
  expect(screen.getByText("18.40 MXN por USD")).toBeVisible();
  expect(screen.getByText("MXN 160.00")).toBeVisible();
  expect(screen.getByText("USD 150.00")).toBeVisible();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByText("Otros pagos")).toBeNull();
  expect(mock.rpc).toHaveBeenNthCalledWith(1, ...accion("pares", { cuenta: op.cuenta, linea: linea.id, inicio: fecha, fin: fecha }));
  expect(mock.rpc).toHaveBeenNthCalledWith(2, ...accion("vista", destinos));
  const confirmar = boton(/Registrar y vincular/);
  fireEvent.click(screen.getByLabelText(/Verifiqué ambas/));
  expect(confirmar).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo del registro"), { target: { value: motivo } });
  expect(confirmar).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Verifiqué ambas/));
  fireEvent.click(confirmar);
  fireEvent.click(confirmar);
  expect(await screen.findByText(/TR-0001 · Traspaso registrado/)).toBeVisible();
  expect(mock.rpc).toHaveBeenNthCalledWith(3, ...accion("registrar", { ...destinos, clave: expect.any(String), motivo, revision: vista.version }));
  expect(mock.notify).toHaveBeenCalledOnce();
  expect(screen.getAllByText(/Pendiente de vincular .*0.00/)).toHaveLength(2);
});

it.each([
  { fecha: "2026-12-15", ref: "2539283.0177.01", folio: "0070616024", usd: 18617.88, mxn: 353024.84, tc: 18.96160250, abono: "353,024.84" },
  { fecha: "2026-12-24", ref: "2695623.0177.01", folio: "0052386026", usd: 9305.03, mxn: 176320, tc: 18.94889108, abono: "176,320.00" },
])("reconcilia el par del $fecha del PDF al centavo con una sola decisión", async ({ fecha, ref, folio, usd, mxn, tc, abono }) => {
  const l = { ...linea, id: destino.linea, statementId: destino.statementId, version: destino.version,
    fecha, importe: -usd, referencia: ref, concepto: "TRASPASO ENTRE CUENTAS / " + ref + " FOLIO: " + folio + " " + mxn + "MXP" };
  const par: VistaFx = {
    ...vista, cuenta: destino.cuenta, linea: l.id, fecha, referencia: ref, contraparte: origen.linea, tipoCambio: tc,
    origen: { ...destino, importe: usd, saldo: usd, proyectado: 0, pendiente: usd },
    destino: { ...origen, importe: mxn, saldo: 0, proyectado: mxn, pendiente: mxn },
  };
  const registro = {
    ...par, estado: "registrado", folio: "TR-42", traspaso: id(),
    origen: { ...par.origen, movimiento: id(), pendiente: 0 },
    destino: { ...par.destino, movimiento: id(), pendiente: 0 },
  };
  responder(pares(par));
  responder(par);
  responder(registro);
  abrir(false, false, vi.fn(), { cuenta: par.cuenta, linea: l, moneda: "USD" });
  fireEvent.click(await screen.findByRole("button", { name: "Revisar traspaso" }));
  const entradaMotivo = await screen.findByLabelText("Motivo del registro");
  expect(screen.getByText(tc + " MXN por USD")).toBeVisible();
  expect(screen.getAllByText("MXN " + abono)).toHaveLength(2);
  fireEvent.change(entradaMotivo, { target: { value: motivo } });
  fireEvent.click(screen.getByLabelText(/Verifiqué ambas/));
  fireEvent.click(boton(/Registrar y vincular/));
  fireEvent.click(boton(/Registrar y vincular/));
  expect(await screen.findByText(/TR-42 · Traspaso registrado/)).toBeVisible();
  expect(screen.getAllByText(/Pendiente de vincular .*0.00/)).toHaveLength(2);
  expect(mock.rpc.mock.calls.filter(([, args]) => args.p_accion === "registrar")).toHaveLength(1);
});

it("completa un traspaso USD a USD con el folio existente y sin cambiar los saldos", async () => {
  const l = { ...linea, id: destino.linea, statementId: destino.statementId, version: destino.version,
    importe: -4865, concepto: "SPID ENVIADO BBASE", revision: { naturaleza: "Traspaso", soporte: "Orden bancaria",
      aclaracion: false, detalle: "Coincide con el folio receptor", contraparte: origen.linea } };
  const par: VistaFx = {
    ...vista, cuenta: destino.cuenta, linea: l.id, contraparte: origen.linea, tipoCambio: 1,
    recuperado: true, traspaso: id(), folio: "TR-existente",
    origen: { ...destino, importe: 4865, saldo: 1000, proyectado: 1000, movimiento: id(), pendiente: 0 },
    destino: { ...origen, moneda: "USD", importe: 4865, saldo: 5000, proyectado: 5000, movimiento: id(), pendiente: 4865 },
  };
  responder(pares(par));
  responder(par);
  responder({ ...par, estado: "registrado", destino: { ...par.destino, pendiente: 0 } });
  abrir(false, false, vi.fn(), { cuenta: par.cuenta, linea: l, moneda: "USD" });
  fireEvent.click(await screen.findByRole("button", { name: "Revisar vínculos faltantes" }));
  expect(await screen.findByText(/Se conservará el traspaso TR-existente/)).toBeVisible();
  expect(screen.getByText("Ambas cuentas en USD")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Motivo del registro"), { target: { value: motivo } });
  fireEvent.click(screen.getByLabelText(/Verifiqué el traspaso/));
  fireEvent.click(boton(/Completar vínculos/));
  expect(await screen.findByText(/TR-existente · Vínculos del traspaso completados/)).toBeVisible();
  expect(screen.getAllByText(/Pendiente de vincular .*0.00/)).toHaveLength(2);
});

it("exige la casilla y la versión MCP para autorizar y al volver consulta el detalle vigente", async () => {
  responder(propuesta);
  responder(detalle);
  responder({ ...propuesta, estado: "registrada", acuse: { resultado: detalle } });
  responder(detalle);
  abrir(true);
  const autorizar = await screen.findByRole("button", { name: /Autorizar traspaso/ });
  expect(autorizar).toBeDisabled();
  expect(mock.rpc).toHaveBeenCalledOnce();
  expect(mock.rpc).toHaveBeenCalledWith(...accion("propuesta", { id: propuesta.id }));
  fireEvent.click(screen.getByLabelText(/Verifiqué ambas/));
  fireEvent.click(autorizar);
  await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith(...accion("detalle", { traspaso: detalle.traspaso })));
  expect(mock.rpc).toHaveBeenCalledWith(...accion("aprobar", { id: propuesta.id, version: propuesta.version }));
  expect(screen.getByText(/TR-0001/)).toBeVisible();
});

it("rechaza expresamente y deja intactos ambos saldos", async () => {
  responder(propuesta);
  responder({ estado: "rechazada" });
  abrir(true);
  fireEvent.click(await screen.findByRole("button", { name: "Rechazar propuesta" }));
  fireEvent.click(boton(/Volver a revisar/));
  fireEvent.click(boton(/Rechazar propuesta/));
  fireEvent.click(boton(/Confirmar rechazo/));
  await screen.findByText(/Se conservaron ambos saldos/);
  expect(mock.rpc).toHaveBeenCalledWith(...accion("rechazar", { id: propuesta.id, version: propuesta.version }));
});

it("revierte el registro completo, exige motivo y cotejo, y muestra el pendiente de ambos lados", async () => {
  responder(pares(detalle));
  responder(detalle);
  responder(reversa);
  abrir();
  fireEvent.click(await screen.findByText("Ver soporte e historial"));
  fireEvent.click(boton(/Revisar reversión/));
  expect(screen.getByText("MXN 2,000.00")).toBeVisible();
  expect(screen.getByText("USD 50.00")).toBeVisible();
  fireEvent.click(boton(/Conservar traspaso/));
  fireEvent.click(screen.getByText("Ver soporte e historial"));
  fireEvent.click(boton(/Revisar reversión/));
  expect(boton(/Confirmar reversión conjunta/)).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo de la reversión"), { target: { value: motivo } });
  expect(boton(/Confirmar reversión conjunta/)).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Verifiqué el efecto/));
  fireEvent.click(boton(/Confirmar reversión conjunta/));
  await screen.findByText(/Traspaso revertido/);
  expect(mock.rpc).toHaveBeenCalledWith(...accion("revertir", { traspaso: detalle.traspaso, revision: detalle.version, motivo }));
  expect(screen.getByText(/Pendiente de vincular · MXN 1,840.00/)).toBeVisible();
  expect(screen.getByText(/Pendiente de vincular · USD 100.00/)).toBeVisible();
  expect(screen.queryByText("Otros pagos")).toBeNull();
});

it.each(["ambiguo", "existente", "parcial", "bloqueado"])("impide registrar un par %s", async estado => {
  responder(pares({ ...vista, estado, destino: null, tipoCambio: null, contraparte: null, folio: "TR-01" }));
  abrir();
  await screen.findByText(/Folio · TR-01/);
  expect(screen.queryByText("Revisar traspaso")).toBeNull();
  expect(screen.getByText("Sólo relación")).toBeInTheDocument();
});

it("muestra el bloqueo del detalle sin exponer la reversión individual", async () => {
  responder(pares(detalle));
  responder({ ...detalle, aviso: "Periodo cerrado" });
  abrir();
  await screen.findByText("Periodo cerrado");
  expect(screen.queryByText("Otros pagos")).toBeNull();
  expect(screen.queryByText("Revisar reversión")).toBeNull();
});

it("impide autorizar propuestas vencidas y no disponibles", async () => {
  responder({ ...propuesta, estado: "vencida" });
  abrir(true);
  expect(await screen.findByText(/La propuesta venció/)).toBeVisible();
  expect(screen.queryByText("Autorizar traspaso histórico")).toBeNull();
});

it("se recupera de un error de lectura y permite volver sin registrar", async () => {
  mock.rpc.mockResolvedValueOnce({ error: { message: "LC_FX_REVISAR" } });
  responder(pares(vista));
  responder(vista);
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Volver a consultar el traspaso" }));
  fireEvent.click(await screen.findByRole("button", { name: "Revisar traspaso" }));
  fireEvent.click(await screen.findByRole("button", { name: "Volver sin registrar" }));
  expect(boton(/Revisar traspaso/)).toBeEnabled();
  expect(mock.rpc).toHaveBeenCalledTimes(3);
});

it("rechaza un enlace ajeno y conserva los errores privados en el servidor", async () => {
  responder({ ...propuesta, id: id() });
  abrir(true);
  expect(await screen.findByRole("alert")).toHaveTextContent("otra cuenta o línea");
  expect(screen.queryByText("Otros pagos")).toBeNull();
});

it("no procesa datos mezclados ni un cambio de versión de la línea", async () => {
  const abono = { cuenta: destino.cuenta, moneda: "USD", linea: { ...linea, id: destino.linea, importe: 100,
    statementId: destino.statementId, version: destino.version } };
  const invertida = { ...vista, cuenta: destino.cuenta, linea: destino.linea, contraparte: origen.linea };
  expect(() => comprobarPareja(invertida, abono)).not.toThrow();
  expect(() => comprobarPareja({ ...vista, tipoCambio: 18 }, op)).toThrow(/tipo de cambio/);
  expect(() => comprobarPareja({ ...vista, contraparte: id() }, op)).toThrow(/no coinciden/);
  expect(() => comprobarPareja({ ...vista, origen: { ...origen, proyectado: 20 } }, op)).toThrow(/no coinciden/);
  expect(() => comprobarPareja(vista, abono)).toThrow(/no coinciden/);
  responder(pares(invertida));
  await expect(consultarFx(op, "")).rejects.toThrow(/cambiaron/);
  responder({ pares: [], truncado: true });
  await expect(consultarFx(op, "")).rejects.toThrow(/más de una/);
  responder(vista);
  await expect(revisarFx(op, { ...vista, destino: null })).rejects.toThrow(/cambiaron/);
  responder({ ...detalle, origen: { ...detalle.origen, pendiente: 1 } });
  await expect(decidirFx(op, { accion: "registrar", vista, motivo, clave: id() })).rejects.toThrow(/historial/);
});

it("muestra la negativa de la revisión sin activar el registro", async () => {
  responder(pares(vista));
  mock.rpc.mockResolvedValueOnce({ error: { message: "LC_FX_EXISTENTE" } });
  abrir();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar traspaso" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Ya existe un registro");
  expect(screen.queryByRole("button", { name: /Registrar y vincular/ })).toBeNull();
});

it("muestra ambos remanentes y enlaces en la ficha del auxiliar con el mismo folio", async () => {
  responder(detalle);
  const traspaso = { id: detalle.traspaso, folio: detalle.folio, fecha, cuenta_origen_id: origen.cuenta,
    cuenta_destino_id: destino.cuenta, moneda_origen: origen.moneda, moneda_destino: destino.moneda,
    monto_origen: origen.importe, monto_destino: destino.importe, comision: 0, tipo_cambio: 1 / 18.4,
    concepto: "Traspaso histórico entre cuentas propias", referencia, estado: "Registrado" };
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <TraspasoDetalleContent detalle={{ traspaso, origen: null, destino: null, movimientos: [] }} />
  </QueryClientProvider></MemoryRouter>);
  expect(await screen.findByText(referencia)).toBeVisible();
  expect(screen.getByText(/Pendiente de vincular · MXN 0.00/)).toBeVisible();
  expect(screen.getByText(/Pendiente de vincular · USD 0.00/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Ver línea de Banco US" })).toHaveAttribute("href",
    "/tesoreria/conciliacion?cuenta=" + destino.cuenta + "&mes=2026-08&linea=" + destino.linea);
});
