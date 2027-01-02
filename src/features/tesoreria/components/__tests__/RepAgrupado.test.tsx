import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MovimientoBBVA } from "../../domain/conciliacionTypes";
import { PanelConciliacionMovimiento } from "../PanelConciliacionMovimiento";
import { solicitarRep } from "../../services/repAgrupado";
import { EstadoVinculoMovimiento } from "../EstadoVinculoMovimiento";

const mock = vi.hoisted(() => ({
  invoke: vi.fn(), mutar: vi.fn(), role: "contador", vigente: true, org: "", sugerir: vi.fn(), refrescar: vi.fn(),
}));
vi.mock("@tanstack/react-query", async importOriginal => ({
  ...await importOriginal<typeof import("@tanstack/react-query")>(),
  useQueryClient: () => ({ invalidateQueries: mock.refrescar }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: mock.invoke } } }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: mock.role, canEmitirFactura: mock.role === "contador" }),
}));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({
    userId: "actor", organizationId: mock.org, generation: 1, role: mock.role, isCurrent: () => mock.vigente,
  }),
}));
vi.mock("@/features/tesoreria/services", () => ({ esMovimientoManual: () => false }));
vi.mock("@/features/tesoreria/components/DetallePagoSheet", () => ({ DetallePagoSheet: () => null }));
vi.mock("@/features/tesoreria/components/PanelConciliacionEstados", () => ({ EstadoPanelConciliacion: () => null }));
vi.mock("@/features/tesoreria/hooks", () => {
  const mutacion = () => ({ mutate: mock.mutar });
  return {
    useConciliarPago: mutacion, useIgnorarMovimiento: mutacion, useDesconciliar: mutacion,
    useEliminarMovimientoManual: mutacion, useSugerirCandidatos: mock.sugerir,
  };
});

const id = (n: number) => "aa000000-0000-4000-8000-" + String(n).padStart(12, "0");
const m: MovimientoBBVA = {
  id: id(1), cuenta_bancaria_id: id(2), organization_id: id(3),
  fecha: "2026-12-07", concepto: "Abono sintético", referencia: "PRUEBA", cargo: 0, abono: 63220,
  saldo: null, hash_dedupe: "a".repeat(40), origen: "estado_cuenta", estado_conciliacion: "Pendiente",
  pago_factura_id: null, pago_factura_lote_id: null, pago_proveedor_id: null, pago_proveedor_lote_id: null,
  anticipo_proveedor_id: null, traspaso_id: null, conciliado_at: null, conciliado_por: null, motivo_ignorar: "",
  importado_en: "2026-12-07T12:00:00Z", importado_por: id(77), deleted_at: null, deleted_by: null,
};
const abono = { movimiento: m.id, fecha: m.fecha, importe: m.abono };
const resumen = {
  ...abono, moneda: "MXN", emisor: "AAA010101AAA", receptor: "BBB010101BBB", cliente: id(4),
  facturas: [
    { uuid: id(5), folio: "848", fecha: "2026-10-02", original: 28420, credito: 0, aplicado: 28420, base: 24500, iva: 3920, saldo: 0 },
    { uuid: id(6), folio: "957", fecha: "2026-11-05", original: 47560, credito: 12760, aplicado: 34800, base: 30000, iva: 4800, saldo: 0 },
  ],
  notas: [{ uuid: id(7), factura: id(6), importe: 12760, fecha: "2026-11-29" }],
};
const disponible = { ...abono, estado: "disponible" };
const revision = "a".repeat(64);
const vista = { ...abono, resumen, estado: "previsualizado", revision };
const aplicado = { ...vista, estado: "aplicado", rep: id(8), folio: "P100", verificado: "2026-12-07T21:23:00Z" };
const xmls = [
  '\uFEFF<?xml version="1.0"?>\r\n<Comprobante Folio="848" TipoDeComprobante="I" MetodoPago="PPD" Moneda="MXN" Total="28420" />\r\n',
  '  <Comprobante Folio="957" TipoDeComprobante="I" MetodoPago="PPD" Moneda="MXN" Total="47560" Concepto="Prueba sintética" />',
  '<Comprobante TipoDeComprobante="E" Moneda="MXN" Total="12760"><CfdiRelacionados TipoRelacion="01"/></Comprobante>',
];
const archivos = () => xmls.map((xml, i) => new File([xml], "privado-" + i + ".xml", { type: "application/xml" }));
const consulta = { paso: "consultar", movimiento: m.id };
const timbrar = "Timbrar un REP y aplicar";
const titulo = "REP de facturas externas";
const selector = "XML de facturas y notas de crédito";
const hora = "Hora del abono (opcional)";
const capturarHora = (value: string) => fireEvent.change(screen.getByLabelText(hora), { target: { value } });
const boton = (name: string) => screen.getByRole("button", { name });
const pulsar = (name: string) => fireEvent.click(boton(name));
const subir = (files: File[]) => fireEvent.change(screen.getByLabelText(selector), { target: { files } });
const responder = (data: object) => mock.invoke.mockResolvedValueOnce({ data, error: null });
const fallo = (error: string) => mock.invoke.mockResolvedValueOnce({
  data: null, error: { context: Response.json({ error, message: "XML privado de prueba" }, { status: 409 }) },
});
const cuerpos = () => mock.invoke.mock.calls.map(([, opciones]) => opciones.body);
const panel = (movimiento = m, moneda = "MXN") => (
  <PanelConciliacionMovimiento movimiento={movimiento} moneda={moneda} onClose={vi.fn()} />
);
async function abrir(movimiento = m) {
  responder(disponible);
  const ui = render(panel(movimiento));
  expect(mock.invoke).not.toHaveBeenCalled();
  pulsar(titulo);
  await screen.findByLabelText(selector);
  expect(screen.getByText("ID del abono para MCP")).toHaveTextContent(movimiento.id);
  return ui;
}
async function previsualizar() {
  responder(vista);
  subir(archivos());
  pulsar("Previsualizar REP");
  await screen.findByRole("checkbox", { name: /Revisé todos los REP/ });
}

beforeEach(() => {
  mock.invoke.mockReset();
  mock.sugerir.mockReset().mockReturnValue({});
  mock.refrescar.mockClear();
  mock.role = "contador";
  mock.org = m.organization_id;
  mock.vigente = true;
});
afterEach(() => {
  expect(mock.mutar).not.toHaveBeenCalled();
  expect(document.body).not.toHaveTextContent(/Comprobante Folio|privado-|XML privado de prueba/);
});

it("previsualiza un abono con dos facturas y una nota, y timbra una sola vez tras revisión expresa", async () => {
  await abrir();
  expect(screen.getByRole("dialog")).toHaveTextContent("Abono del 07/12/2026 · MXN 63,220.00");
  expect(boton("Previsualizar REP")).toBeDisabled();
  await previsualizar();
  expect(screen.getByText(/12:00:00 \(hora desconocida\)/)).toBeVisible();
  expect(screen.getByText(/Factura 848/)).toBeVisible();
  expect(screen.getByText(/Factura 957/).closest("section")).toHaveTextContent("Saldo anteriorMXN 34,800.00");
  expect(screen.getByText("−MXN 12,760.00")).toBeVisible();
  expect(screen.getByText(/Base MXN 30,000.00 · IVA MXN 4,800.00/)).toBeVisible();
  expect(screen.getAllByText("Saldo esperado")).toHaveLength(2);
  expect(boton(timbrar)).toBeDisabled();
  pulsar(timbrar);
  expect(cuerpos()).toEqual([consulta, { paso: "previsualizar", movimiento: m.id, xmls }]);
  expect(mock.invoke).toHaveBeenCalledWith("rep-agrupado", expect.objectContaining({
    headers: { "x-organization-id": m.organization_id }, body: consulta,
  }));
  responder(aplicado);
  fireEvent.click(screen.getByRole("checkbox", { name: /Revisé todos los REP en el SAT y en el ERP anterior/ }));
  const emitir = boton(timbrar);
  fireEvent.click(emitir);
  fireEvent.click(emitir);
  await screen.findByText("REP emitido y abono aplicado");
  expect(screen.getByText(/Evita registrar otro cobro/)).toBeVisible();
  expect(screen.getByText(/REP P100/)).toHaveTextContent(id(8));
  expect(screen.getAllByText("Saldo final")).toHaveLength(2);
  expect(cuerpos().slice(2)).toEqual([{
    paso: "timbrar", movimiento: m.id, revision, xmls, autorizacion: "TIMBRAR REP AGRUPADO", sinPrevios: true,
  }]);
});

it("permite corregir la hora del CEP, exige nueva revisión y envía exactamente esa hora al timbrar", async () => {
  await abrir();
  capturarHora("09:42:00");
  subir(archivos());
  responder({ ...vista, horaPago: "09:42:00" });
  pulsar("Previsualizar REP");
  await screen.findByText(/Hora del abono · 09:42:00/);
  fireEvent.click(screen.getByRole("checkbox"));
  pulsar("Cambiar XML u hora");
  expect(screen.getByLabelText(hora)).toHaveValue("09:42:00");
  const horaPago = "09:42:13";
  const nueva = "b".repeat(64);
  capturarHora(horaPago);
  responder({ ...vista, horaPago, revision: nueva });
  pulsar("Previsualizar REP");
  await screen.findByText(/Hora del abono · 09:42:13/);
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(boton(timbrar)).toBeDisabled();
  responder(aplicado);
  fireEvent.click(screen.getByRole("checkbox"));
  pulsar(timbrar);
  await screen.findByText("REP emitido y abono aplicado");
  expect(cuerpos().slice(1)).toEqual([
    { paso: "previsualizar", movimiento: m.id, xmls, horaPago: "09:42:00" },
    { paso: "previsualizar", movimiento: m.id, xmls, horaPago },
    { paso: "timbrar", movimiento: m.id, xmls, horaPago, revision: nueva, autorizacion: "TIMBRAR REP AGRUPADO", sinPrevios: true },
  ]);
});

it.each([undefined, "12:00:00", "09:42"])("bloquea la autorización si la vista devuelve otra hora (%s)", async horaPago => {
  await abrir();
  subir(archivos());
  capturarHora("09:42:13");
  responder({ ...vista, horaPago });
  pulsar("Previsualizar REP");
  await screen.findByRole("alert");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: timbrar })).toBeNull();
  expect(cuerpos().map(b => b.paso)).toEqual(["consultar", "previsualizar"]);
});

it("impide usar una hora parcial o inválida como mediodía y borra la hora al cerrar o cambiar de abono", async () => {
  const ui = await abrir();
  subir(archivos());
  for (const valor of ["09:42", "24:00:00", "09:60:13", "09:42:60", "09:42:13Z", " "]) {
    capturarHora(valor);
    expect(screen.getByLabelText(hora)).toHaveAttribute("aria-invalid", "true");
    expect(boton("Previsualizar REP")).toBeDisabled();
  }
  capturarHora("00:00:00");
  expect(boton("Previsualizar REP")).toBeEnabled();
  fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
  responder(disponible);
  pulsar(titulo);
  expect(await screen.findByLabelText(hora)).toHaveValue("");
  capturarHora("09:42:13");
  ui.rerender(panel({ ...m, id: id(44) }));
  responder({ ...disponible, movimiento: id(44) });
  pulsar(titulo);
  expect(await screen.findByLabelText(hora)).toHaveValue("");
  expect(cuerpos().map(b => b.paso)).toEqual(["consultar", "consultar", "consultar"]);
});

it.each(["PENDIENTE", "red", "DUPLICADO"])("tras un intento con %s sólo permite consultar y recuperar", async codigo => {
  await abrir();
  await previsualizar();
  if (codigo === "red") mock.invoke.mockRejectedValueOnce(new Error("XML privado de prueba"));
  else fallo(codigo);
  fireEvent.click(screen.getByRole("checkbox"));
  pulsar(timbrar);
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: timbrar })).toBeNull();
  expect(screen.queryByLabelText(selector)).toBeNull();
  responder({ ...vista, estado: "reservado" });
  pulsar("Consultar y recuperar");
  await screen.findByText("Emisión pendiente de confirmar");
  responder({ ...vista, estado: "emitido" });
  pulsar("Consultar y recuperar");
  await screen.findByText(/UUID y aplicación por confirmar/);
  expect(screen.queryByText("Saldo final")).toBeNull();
  responder(aplicado);
  pulsar("Consultar y recuperar");
  await screen.findByText("REP emitido y abono aplicado");
  expect(cuerpos().slice(3)).toEqual([consulta, consulta, consulta]);
});

it("recupera el REP del mismo movimiento al volver a abrirlo sin pedir archivos", async () => {
  responder({ ...vista, estado: "reservado" });
  const ui = render(panel());
  pulsar(titulo);
  await screen.findByText("Emisión pendiente de confirmar");
  ui.unmount();
  responder(aplicado);
  render(panel({ ...m, estado_conciliacion: "Conciliado" }));
  pulsar(titulo);
  await screen.findByText("REP emitido y abono aplicado");
  expect(cuerpos()).toEqual([consulta, consulta]);
  expect(screen.queryByLabelText(selector)).toBeNull();
});

it("Evergreen 63,000 conserva el PDF y oculta la asociación y el REP sólo al confirmarse el reintegro", async () => {
  const abono = { ...m, abono: 63000, concepto: "Evergreen BBVA 9430" };
  const vinculo = { estado: "vinculado" } as const;
  const ui = render(<PanelConciliacionMovimiento movimiento={abono} vinculo={vinculo} onClose={vi.fn()} />);
  expect(screen.getByText("Sin pago asociado")).toBeVisible();
  expect(mock.sugerir).toHaveBeenCalledWith(abono);
  const conciliado = { ...abono, reintegroConciliado: true };
  ui.rerender(<PanelConciliacionMovimiento movimiento={conciliado} vinculo={vinculo} onClose={vi.fn()} />);
  expect(screen.getByText("Reintegro conciliado")).toBeVisible();
  expect(screen.getByText("Vinculado al PDF")).toBeVisible();
  expect(screen.queryByText("Sin pago asociado")).toBeNull();
  expect(screen.queryByRole("button", { name: /REP|Ignorar|Eliminar/ })).toBeNull();
  expect(mock.sugerir).toHaveBeenLastCalledWith(null);
  ui.rerender(panel(conciliado));
  expect(screen.getByText("Reintegro conciliado")).toBeVisible();
  expect(screen.queryByRole("button", { name: /REP/ })).toBeNull();
  await expect(solicitarRep(conciliado, { paso: "consultar" })).rejects.toMatchObject({ codigo: "CAMBIO" });
  expect(mock.invoke).not.toHaveBeenCalled();
});

it("Quimcelt muestra el cobro y la conciliación del PDF por separado y sólo permite consultar P241", async () => {
  const movimiento = { ...m, repAgrupado: { folio: "P241" } };
  const vinculo = { estado: "vinculado" } as const;
  const ui = render(<PanelConciliacionMovimiento movimiento={movimiento} vinculo={vinculo} onClose={vi.fn()} />);
  expect(screen.getByText("Cobrado · REP P241")).toBeVisible();
  expect(screen.getByText("Vinculado al PDF")).toBeVisible();
  expect(screen.queryByText("Sin pago asociado")).toBeNull();
  expect(mock.sugerir).toHaveBeenCalledWith(null);
  responder({ ...aplicado, folio: "P241" });
  pulsar("Consultar REP de facturas externas");
  await screen.findByText("REP emitido y abono aplicado");
  expect(screen.queryByLabelText(selector)).toBeNull();
  expect(screen.queryByRole("button", { name: timbrar })).toBeNull();
  fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
  expect(mock.refrescar).toHaveBeenCalledWith({ queryKey: ["tesoreria"] });
  expect(cuerpos()).toEqual([consulta]);
  ui.rerender(<EstadoVinculoMovimiento movimiento={movimiento} vinculo={vinculo} />);
  expect(screen.getByText("Cobrado · REP P241")).toBeVisible();
  expect(screen.getByText("Vinculado al PDF")).toBeVisible();
  ui.rerender(<EstadoVinculoMovimiento movimiento={movimiento} />);
  expect(screen.getByText("Cobrado · REP P241")).toBeVisible();
  expect(screen.queryByText("Vinculado al PDF")).toBeNull();
});

it("una reserva no se trata como cobro y una respuesta contradictoria no habilita un nuevo REP", async () => {
  const movimiento = { ...m, repAgrupado: { folio: null } };
  render(panel(movimiento));
  expect(screen.getByText("REP agrupado por confirmar")).toBeVisible();
  expect(mock.sugerir).toHaveBeenCalledWith(null);
  responder(disponible);
  pulsar("Consultar REP de facturas externas");
  await screen.findByRole("alert");
  expect(screen.queryByLabelText(selector)).toBeNull();
  expect(boton("Consultar y recuperar")).toBeEnabled();
  await expect(solicitarRep(movimiento, { paso: "previsualizar", xmls })).rejects.toMatchObject({ codigo: "PENDIENTE" });
  expect(cuerpos()).toEqual([consulta]);
});

it("descarta el consentimiento si se cambian los XML y al cambiar el movimiento", async () => {
  const ui = await abrir();
  await previsualizar();
  fireEvent.click(screen.getByRole("checkbox"));
  pulsar("Cambiar XML u hora");
  await previsualizar();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(boton(timbrar)).toBeDisabled();
  ui.rerender(panel({ ...m, id: id(44) }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cuerpos().map(b => b.paso)).toEqual(["consultar", "previsualizar", "previsualizar"]);
});

it("no ofrece timbrar ante una revisión incompleta ni datos de otro abono", async () => {
  await abrir();
  responder({ ...vista, resumen: { ...resumen, notas: [] } });
  subir(archivos());
  pulsar("Previsualizar REP");
  await screen.findByRole("alert");
  responder({ ...aplicado, movimiento: id(33) });
  pulsar("Consultar y recuperar");
  await screen.findByRole("alert");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByText(/REP P100/)).toBeNull();
});

it("bloquea archivos con extensión, cantidad, tamaño, codificación o contenido inválidos", async () => {
  await abrir();
  const [uno, dos] = archivos();
  for (const invalido of [
    [uno], Array<File>(13).fill(uno), [uno, new File(["<x/>"], "dos.pdf")],
    [uno, new File([new Uint8Array(262145)], "grande.xml")],
    Array<File>(5).fill(new File([new Uint8Array(262144)], "grande.xml")),
  ]) {
    subir(invalido);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(boton("Previsualizar REP")).toBeDisabled();
  }
  for (const invalido of [dos, new File([new Uint8Array([60, 255])], "invalido.xml")]) {
    subir([dos, invalido]);
    pulsar("Previsualizar REP");
    await screen.findByText(/Elige XML distintos/);
  }
  expect(cuerpos()).toEqual([consulta]);
});

it("permite corregir errores documentales sin divulgar mensajes sin filtrar", async () => {
  await abrir();
  fallo("DOCUMENTOS");
  subir(archivos());
  pulsar("Previsualizar REP");
  expect(await screen.findByRole("alert")).toHaveTextContent(/Comprueba que los XML/);
  await previsualizar();
  expect(boton(timbrar)).toBeDisabled();
});

it("exige cotejar el depósito y el ordenante contra el banco antes de autorizar una captura manual del estado de cuenta", async () => {
  await abrir({ ...m, hash_dedupe: "manual-" + id(11), referencia: "DEP-PRUEBA" });
  await previsualizar();
  expect(screen.getByText(/Captura manual · Referencia DEP-PRUEBA/)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: /Revisé todos los REP/ }));
  expect(boton(timbrar)).toBeDisabled();
  const banco = screen.getByRole("checkbox", { name: /Cotejé el depósito y el ordenante/ });
  fireEvent.click(banco);
  expect(boton(timbrar)).toBeEnabled();
  pulsar("Cambiar XML u hora");
  await previsualizar();
  expect(screen.getByRole("checkbox", { name: /Cotejé el depósito y el ordenante/ })).not.toBeChecked();
  expect(boton(timbrar)).toBeDisabled();
  expect(cuerpos().map(b => b.paso)).toEqual(["consultar", "previsualizar", "previsualizar"]);
});

it("no expone el flujo a otra empresa ni con permiso insuficiente, cargo, origen o moneda distinta", () => {
  const ui = render(panel(m, "USD"));
  expect(screen.queryByText(titulo)).toBeNull();
  for (const movimiento of [{ ...m, cargo: 10, abono: 0 }, { ...m, origen: "manual" }, { ...m, organization_id: id(90) }]) {
    ui.rerender(panel(movimiento));
    expect(screen.queryByText(titulo)).toBeNull();
  }
  mock.role = "tesorero";
  ui.rerender(panel());
  expect(screen.queryByText(titulo)).toBeNull();
  expect(mock.invoke).not.toHaveBeenCalled();
});

it("si cambia la sesión durante la lectura de XML no envía documentos", async () => {
  await abrir();
  const documentos = archivos();
  let resolver!: (contenido: ArrayBuffer) => void;
  vi.spyOn(documentos[0], "arrayBuffer").mockImplementation(() => new Promise(resolve => { resolver = resolve; }));
  subir(documentos);
  pulsar("Previsualizar REP");
  await waitFor(() => expect(resolver).toBeDefined());
  mock.vigente = false;
  await act(async () => resolver(new TextEncoder().encode("<x/>").buffer));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cuerpos()).toEqual([consulta]);
});

it("ante un cambio de sesión después de autorizar cierra la revisión sin enviar a timbrar", async () => {
  await abrir();
  await previsualizar();
  fireEvent.click(screen.getByRole("checkbox"));
  mock.vigente = false;
  pulsar(timbrar);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cuerpos().map(b => b.paso)).toEqual(["consultar", "previsualizar"]);
});
