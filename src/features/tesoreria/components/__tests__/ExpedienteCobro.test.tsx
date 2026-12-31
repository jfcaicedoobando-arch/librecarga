import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { useExpedienteCobro, useSoporteDeposito } from "../../hooks/useExpedienteCobro";
import { ExpedienteCobro } from "../ExpedienteCobro";
import { MARCA_REP } from "../../domain/soporteRep";
import { verificarRepExtracto } from "../../services/verificarRepExtracto";
import { guardar } from "../../services/evidencia";
import { guardarAviso, coincideReparto, consultarExpediente } from "../../services/expedienteCobro";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/services/conciliacion2027", () => ({ clienteConciliacion: () => ({ rpc }) }));
vi.mock("@/hooks/shared/usePermissions", () => ({ usePermissions: () => ({ role: "contador" }) }));
vi.mock("../../services/verificarRepExtracto", () => ({ verificarRepExtracto: vi.fn().mockResolvedValue(undefined) }));

const linea = {
  id: "l", importe: 100, fecha: "2026-08-01", saldo: null, archivo: "qa.pdf", concepto: "Abono",
  referencia: "QA-123", ocurrencia: 1, revision: null, versionLinea: "v1", vinculos: [],
};
const partidas = [{ movimiento: "m1", importe: 90 }, { movimiento: "m2", importe: 10 }];
const motivo = "Confirmación del cliente";
const fecha = "2026-08-01T18:04:00Z";
const pdf = new File(["%PDF-1.5 ejemplo %%EOF"], "aviso.pdf", { type: "application/pdf" });
const soporte = {
  version: 1, autor: "usuario", motivo, id: "h1", referencia: "", creado: fecha, partidas, retirada: false,
  desglose: [
    { pago: "p1", factura: "f1", folio: "F-1", monto: 90, moneda: "USD", uuid: "folio-xml", rep: "recibo" },
    { pago: "p2", factura: "f2", folio: "F-2", monto: 10, moneda: "USD", uuid: null, rep: null },
  ],
};
const datos = {
  version: 1, vigente: true, historial: [soporte], correcciones: [{ antes: 100.5, despues: 100, ajuste: 0.5,
    diferencia: 0.5, moneda: "USD", tratamiento: "nc", fecha, motivo, autor: "usuario", folio: "F-1" }],
};
const vacio = { ...datos, historial: [], correcciones: [] };
function Panel({ editable = true, seleccion = partidas }) {
  const [nota, anotar] = useState(motivo);
  const panel = useSoporteDeposito("c", linea, nota, editable, anotar);
  return <>{panel.lectura}{panel.props.expediente?.(seleccion)}
    {panel.props.soportePendiente?.(seleccion) && <p>Falta aviso</p>}</>;
}
function mostrar(editable = true, seleccion = partidas) {
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}><Panel editable={editable} seleccion={seleccion} /></QueryClientProvider></MemoryRouter>);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Expediente del depósito/ }));
}
beforeEach(() => { rpc.mockReset(); });

it("conserva el archivo al corregir la justificación y pide un cotejo nuevo", async () => {
  rpc.mockResolvedValue({ data: vacio });
  mostrar();
  const archivo = await screen.findByLabelText(/Aviso y desglose/);
  expect(screen.queryByRole("radio", { name: "Extracto bancario y REP" })).toBeNull();
  fireEvent.change(archivo, { target: { files: [pdf] } });
  const cotejo = screen.getByLabelText(/Cotejé el ordenante/);
  fireEvent.click(cotejo);
  const nota = screen.getByLabelText(/Justificación del aviso/);
  fireEvent.change(nota, { target: { value: "" } });
  expect(cotejo).not.toBeChecked();
  expect(screen.getByText(/Completa la justificación/)).toBeVisible();
  fireEvent.change(nota, { target: { value: "Corrección por correo" } });
  expect(screen.getByText("aviso.pdf")).toBeVisible();
  const boton = screen.getByRole("button", { name: "Guardar expediente" });
  expect(boton).toBeDisabled();
  fireEvent.click(cotejo);
  expect(boton).toBeEnabled();
});

it("exige revisión expresa y guarda el aviso sin confirmar el cobro", async () => {
  rpc.mockResolvedValueOnce({ data: vacio }).mockResolvedValueOnce({ data: { ok: true } }).mockResolvedValue({ data: datos });
  mostrar();
  expect(await screen.findByText(/Sin avisos/)).toBeVisible();
  const guardarPdf = screen.getByRole("button", { name: "Guardar expediente" });
  fireEvent.change(screen.getByLabelText(/Aviso y desglose/), { target: { files: [pdf] } });
  expect(guardarPdf).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Cotejé el ordenante/));
  fireEvent.click(guardarPdf);
  expect(await screen.findByText(/Reparto documentado/)).toBeVisible();
  expect(screen.queryByText("Falta aviso")).toBeNull();
  expect(rpc.mock.calls.map(([, p]) => p.p_accion)).toEqual(["consultar", "guardar", "consultar"]);
  expect(rpc.mock.calls[1][1].p_datos).toEqual({ archivo: btoa("%PDF-1.5 ejemplo %%EOF"), motivo, partidas, version: 1, versionLinea: "v1" });
  fireEvent.click(screen.getByText(/Corrección de F-1/));
  expect(screen.getByText(/Bonificación propuesta/)).toBeVisible();
});

it("recupera una versión anterior sólo para lectura y descarga con sesión vigente", async () => {
  rpc.mockResolvedValueOnce({ data: { ...datos, version: 2 } }).mockResolvedValueOnce({ data: btoa("pdf") })
    .mockResolvedValue({ error: { message: "privado" } });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const crear = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:aviso");
  mostrar(false);
  fireEvent.click(await screen.findByText(/Versión anterior/));
  expect(screen.getByRole("link", { name: "F-1" })).toHaveAttribute("href", "/facturacion/f1?tab=cobros#cobro-p1");
  expect(screen.queryByText("Guardar expediente")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Descargar aviso" }));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(crear).toHaveBeenCalledOnce();
  click.mockRestore();
  crear.mockRestore();
  await waitFor(() => expect(screen.getByText("Descargar aviso")).toBeEnabled());
  fireEvent.click(screen.getByText("Descargar aviso"));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo descargar");
});

it("permite reintentar la consulta y evita capturar sin PDF vigente", async () => {
  rpc.mockResolvedValueOnce({ error: {} }).mockResolvedValue({ data: { ...vacio, version: null } });
  mostrar();
  fireEvent.click(await screen.findByText("Reintentar consulta"));
  expect(await screen.findByText(/requiere un estado PDF/)).toBeVisible();
});
it("avisa si falta selección", async () => {
  rpc.mockResolvedValue({ data: vacio });
  mostrar(true, []);
  expect(await screen.findByText(/Selecciona los cobros/)).toBeVisible();
});
it("descarta archivos inválidos y aisla las versiones y partidas", async () => {
  await expect(guardarAviso({ pdf: new File(["x"], "falso.pdf"), partidas, motivo, version: 1, linea: "l" })).rejects.toThrow(/PDF/);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({ data: datos });
  const lectura = await consultarExpediente("l");
  expect(coincideReparto(lectura, [...partidas].reverse())).toBe(true);
  expect(coincideReparto(lectura, partidas.slice(1))).toBe(false);
  expect(coincideReparto({ ...lectura, vigente: false }, partidas)).toBe(false);
  expect(coincideReparto({ ...lectura, version: 2 }, partidas)).toBe(false);
});
it("las sugerencias pasan por la revisión del expediente aun ante un error de servidor", async () => {
  const propuesta = { expediente: true, modo: "remesa", partidas: partidas.map(p => ({ ...p, linea: "l" })) };
  rpc.mockResolvedValueOnce({ data: { ok: true } }).mockResolvedValue({ error: { message: "interno" } });
  await expect(guardar("c", "confirmar", propuesta)).resolves.toEqual({ ok: true });
  expect(rpc).toHaveBeenCalledWith("banco_expediente_cobro", expect.objectContaining({ p_accion: "confirmar", p_linea: "l" }));
  await expect(guardar("c", "confirmar", propuesta)).rejects.toThrow(/Revisa el aviso/);
});

it("conserva el canal normal para distribuir sin propuesta de expediente", async () => {
  rpc.mockResolvedValueOnce({ data: { ok: true } });
  await expect(guardar("c", "confirmar", { partidas })).resolves.toEqual({ ok: true });
  expect(rpc).toHaveBeenCalledWith("banco_operar", expect.objectContaining({ p_cuenta: "c", p_accion: "confirmar" }));
});

it("pide cotejar de nuevo después de un rechazo y oculta el error privado", async () => {
  rpc.mockResolvedValueOnce({ data: vacio }).mockResolvedValue({ error: { message: "privado" } });
  mostrar();
  fireEvent.change(await screen.findByLabelText(/Aviso y desglose/), { target: { files: [pdf] } });
  const confirmar = screen.getByLabelText(/Cotejé el ordenante/);
  fireEvent.click(confirmar);
  fireEvent.click(screen.getByRole("button", { name: "Guardar expediente" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/No se guardó/);
  expect(screen.queryByText(/privado/)).toBeNull();
  expect(confirmar).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Guardar expediente" })).toBeDisabled();
});

function PanelExtracto({ clave, soloExtracto }: { clave: string; soloExtracto?: boolean }) {
  const [nota, anotar] = useState("Extracto y dos REP");
  const panel = useExpedienteCobro("c", linea);
  return <ExpedienteCobro panel={panel} linea={linea} partidas={partidas} motivo={nota} anotar={anotar} extracto={clave} soloExtracto={soloExtracto} />;
}

it("pide el extracto en fechas distintas, nunca sustituye los REP por un aviso", async () => {
  rpc.mockResolvedValue({ data: vacio });
  const client = new QueryClient();
  const vista = (clave: string) => <MemoryRouter><QueryClientProvider client={client}>
    <PanelExtracto clave={clave} soloExtracto />
  </QueryClientProvider></MemoryRouter>;
  const { rerender } = render(vista(""));
  fireEvent.click(screen.getByText("Expediente del depósito"));
  expect(await screen.findByText(/Para combinar fechas/)).toBeVisible();
  expect(screen.queryByText("Guardar expediente")).toBeNull();
  rerender(vista("clave de la remesa"));
  expect(screen.getByLabelText(/Extracto bancario y desglose/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/Aviso y desglose/)).toBeNull();
  expect(screen.getByRole("checkbox", { name: /dos días naturales/ })).not.toBeChecked();
});

it("requiere elegir el extracto y cotejar cada reparto antes de guardar un soporte identificado", async () => {
  const client = new QueryClient();
  const vista = (clave: string) => <MemoryRouter><QueryClientProvider client={client}><PanelExtracto clave={clave} /></QueryClientProvider></MemoryRouter>;
  const justificacion = "Dos REP cotejados al centavo";
  const respaldo = { ...soporte, motivo: MARCA_REP + justificacion };
  rpc.mockResolvedValueOnce({ data: vacio }).mockResolvedValueOnce({ data: { ok: true } })
    .mockResolvedValue({ data: { ...vacio, historial: [respaldo] } });
  const { rerender } = render(vista("clave A"));
  fireEvent.click(screen.getByText("Expediente del depósito"));
  const alternativa = () => screen.getByRole("radio", { name: "Extracto bancario y REP" });
  const cotejo = () => screen.getByRole("checkbox", { name: /al centavo/ });
  expect(await screen.findByRole("radio", { name: "Aviso del cliente" })).toBeChecked();
  fireEvent.click(screen.getByLabelText(/Cotejé el ordenante/));
  fireEvent.click(alternativa());
  expect(cotejo()).not.toBeChecked();
  fireEvent.click(cotejo());
  rerender(vista("clave B"));
  expect(alternativa()).not.toBeChecked();
  fireEvent.click(alternativa());
  expect(cotejo()).not.toBeChecked();
  fireEvent.click(cotejo());
  const archivo = new File(["%PDF-1.5 extracto %%EOF"], "extracto.pdf", { type: "application/pdf" });
  fireEvent.change(screen.getByLabelText(/Extracto bancario y desglose/), { target: { files: [archivo] } });
  expect(cotejo()).not.toBeChecked();
  fireEvent.click(cotejo());
  const nota = screen.getByLabelText(/Justificación del reparto con extracto/);
  expect(nota).toHaveAttribute("maxlength", String(500 - MARCA_REP.length));
  fireEvent.change(nota, { target: { value: " " + justificacion + " " } });
  expect(cotejo()).not.toBeChecked();
  const boton = screen.getByText("Guardar expediente");
  expect(boton).toBeDisabled();
  fireEvent.click(cotejo());
  fireEvent.click(boton);
  fireEvent.click(await screen.findByText(/Extracto bancario y REP · PDF/));
  expect(screen.getByText("Descargar extracto y REP")).toBeVisible();
  expect(verificarRepExtracto).toHaveBeenCalledExactlyOnceWith("clave B");
  expect(rpc.mock.calls[1][1].p_datos).toEqual({ archivo: btoa("%PDF-1.5 extracto %%EOF"), motivo: respaldo.motivo, partidas, version: 1, versionLinea: "v1" });
});
