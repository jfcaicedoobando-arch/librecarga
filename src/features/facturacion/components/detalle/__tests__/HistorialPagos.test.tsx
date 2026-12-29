import type { ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { EstadoRepAbierto } from "../../../services/estadosRep";
import { HistorialPagos } from "../HistorialPagos";
import { PropuestaRepMcp } from "../PropuestaRepMcp";

const h = vi.hoisted(() => ({ invoke: vi.fn(), timbrar: vi.fn(), consultar: vi.fn(), movil: false, rol: "contador" }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: h.rol, canEmitirFactura: h.rol === "contador" }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock("@/hooks/shared/useIsMobile", () => ({ useIsMobile: () => h.movil }));
vi.mock("@/features/tesoreria", () => ({ CobroEnTesoreria: () => null }));
vi.mock("@/features/facturacion/hooks", () => ({ useTimbrarRep: () => ({ mutateAsync: h.timbrar }) }));
vi.mock("@/features/facturacion/hooks/useConsultarRep", () => ({ useConsultarRep: () => ({ mutate: h.consultar }) }));
vi.mock("@/features/facturacion/components/FacturaDownloadButton", () => ({ FacturaDownloadButton: () => null }));

const org = "aa000000-0000-4000-8000-000000000001";
const factura = "bb000000-0000-4000-8000-000000000002";
const uuid = "cc000000-0000-4000-8000-000000000003";
const otro = "dd000000-0000-4000-8000-000000000004";
const pago = {
  id: "ee000000-0000-4000-8000-000000000005", organization_id: org, factura_id: factura,
  fecha_pago: "2026-06-05", moneda: "MXN", forma_pago: "03", monto: 200, monto_aplicado_factura: 10,
  estado_rep: "Timbrado", serie_rep: "P", folio_rep: 42, uuid_rep: uuid, rep_cancellation_status: "none",
};
const otroPago = { ...pago, id: otro, uuid_rep: "ff000000-0000-4000-8000-000000000006", folio_rep: 41 };
const ambito = { organization_id: org, factura_id: factura };
const solicitud = { body: { ...ambito, sustitucion: "estados" } };
const pendiente: EstadoRepAbierto = { pago_id: pago.id, original: uuid.toUpperCase(), fase: "emitiendo", folio: null };
const respuesta = (...estados: EstadoRepAbierto[]) => ({ data: { ...ambito, estados }, error: null });

function montar(props: Partial<ComponentProps<typeof HistorialPagos>> = {},
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })) {
  const pantalla = () => <QueryClientProvider client={cliente}><MemoryRouter><TooltipProvider>
    <HistorialPagos facturaId={factura} organizationId={org} pagos={[pago]} moneda="USD" canEdit
      onEliminar={vi.fn()} onCancelarRep={vi.fn()} onPreviewRep={vi.fn()} {...props} />
  </TooltipProvider></MemoryRouter></QueryClientProvider>;
  const vista = render(pantalla());
  return () => vista.rerender(pantalla());
}

async function abrirMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Más acciones del pago" }), { key: "Enter" });
  return within(await screen.findByRole("menu"));
}
beforeEach(() => {
  vi.clearAllMocks();
  h.invoke.mockReset();
  h.movil = false;
  h.rol = "contador";
});

it("conserva los documentos sin consultar la bitácora si el editor no tiene permisos fiscales", () => {
  h.rol = "tesorero";
  montar();
  expect(screen.getByRole("group", { name: "Documentos del REP P42" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Más acciones del pago" })).toBeNull();
  expect(h.invoke).not.toHaveBeenCalled();
});

it("permite a Cobranza revisar una sustitución pendiente", async () => {
  h.rol = "ejecutivo_cobranza";
  h.invoke.mockResolvedValueOnce(respuesta(pendiente));
  montar();
  expect(await screen.findByRole("button", { name: "Revisar sustitución de REP P42" })).toBeEnabled();
});

it("un enlace MCP usado muestra una única acción de seguimiento y comparte la lectura de historial", async () => {
  h.invoke.mockResolvedValueOnce(respuesta({ ...pendiente, fase: "cancelando", folio: "P188" }));
  const ruta = "/?mcpRep=" + otro + "&pago=" + pago.id + "&original=" + uuid;
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[ruta]}><TooltipProvider>
    <PropuestaRepMcp pagos={[pago]} factura={factura} editable organizacion={org} />
    <HistorialPagos facturaId={factura} organizationId={org} pagos={[pago]} moneda="USD" canEdit
      onEliminar={vi.fn()} onCancelarRep={vi.fn()} onPreviewRep={vi.fn()} />
  </TooltipProvider></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText(/REP P42 → P188/)).toBeVisible();
  expect(screen.queryByText(/Propuesta del asistente/)).toBeNull();
  expect(screen.getAllByRole("button", { name: /Revisar sustitución/ })).toHaveLength(1);
  expect(screen.getByText(/cada 30 minutos/)).toBeVisible();
  expect(h.invoke).toHaveBeenCalledExactlyOnceWith("facturapi-cancelar-rep", solicitud);
});

it("lee los intentos por factura en una sola llamada y abre únicamente la vista del original seleccionado", async () => {
  h.invoke.mockResolvedValueOnce(respuesta(pendiente)).mockResolvedValueOnce({ data: {
    original: pendiente.original, fase: "emitiendo", sustituto: null, revision: "r1", factura,
    moneda: "MXN", divisa: "USD", anterior: 201, recibido: 200, aplicado: 10,
    saldo: 0, fecha: pago.fecha_pago, parcialidad: 1, equivalencia: 0.05,
  } });
  montar({ pagos: [otroPago, pago] });
  const revisar = await screen.findByRole("button", { name: "Revisar sustitución de REP P42" });
  expect(screen.getByText(/REP P42 · Sustitución por verificar/)).toBeVisible();
  expect(screen.getByText(/No vuelvas a timbrar/)).toBeVisible();
  expect(screen.queryByRole("button", { name: /sustitución de REP P41/ })).toBeNull();
  expect(h.invoke).toHaveBeenCalledExactlyOnceWith("facturapi-cancelar-rep", solicitud);
  expect(h.consultar).not.toHaveBeenCalled();
  expect(h.timbrar).not.toHaveBeenCalled();
  fireEvent.click(revisar);
  const dialogo = within(await screen.findByRole("dialog", { name: "Seguimiento · REP P42" }));
  expect(await dialogo.findByRole("button", { name: "Actualizar estado" })).toBeEnabled();
  expect(dialogo.queryByRole("checkbox")).toBeNull();
  expect(h.invoke).toHaveBeenLastCalledWith("facturapi-cancelar-rep",
    { body: { sustitucion: "vista", pago_id: pago.id, original: pendiente.original } });
  fireEvent.click(dialogo.getByText("Cerrar", { selector: "button" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(revisar).toBeVisible();
  expect(h.invoke).toHaveBeenCalledTimes(2);
});

it.each([false, true])("ofrece revisar el intento abierto y bloquea la cancelación ordinaria, móvil %s", async movil => {
  h.movil = movil;
  h.invoke.mockResolvedValueOnce(respuesta(pendiente));
  montar();
  await screen.findByText(/Sustitución por verificar/);
  const menu = await abrirMenu();
  expect(menu.getByRole("menuitem", { name: "Revisar sustitución" })).toBeVisible();
  expect(menu.queryByRole("menuitem", { name: /Cancelar REP|Sustituir REP/ })).toBeNull();
  expect(menu.getByRole("menuitem", { name: "Eliminar pago" })).toHaveAttribute("aria-disabled", "true");
  expect(h.invoke).toHaveBeenCalledOnce();
});

it.each([
  ["emitido", "Sustituto timbrado"], ["cancelando", "Cancelación del original en trámite"],
  ["rechazada", "Cancelación rechazada o vencida"],
] as const)("muestra ambos folios en fase %s y conserva los documentos del original", async (fase, titulo) => {
  h.invoke.mockResolvedValueOnce(respuesta({ ...pendiente, fase, folio: "P88" }));
  montar();
  expect(await screen.findByText("REP P42 → P88 · " + titulo)).toBeVisible();
  expect(screen.getByRole("group", { name: "Documentos del REP P42" })).toBeVisible();
  expect(screen.queryByRole("group", { name: "Documentos del REP P88" })).toBeNull();
});

it.each([false, true])("mantiene los folios y el acuse pendiente al cambiar de presentación, móvil inicial %s", async movil => {
  h.movil = movil;
  const cancelando = { ...pendiente, fase: "cancelando", folio: "P187" } as const;
  const datos = { original: pendiente.original, revision: "r1", factura, sustituto: otro, fase: "cancelando",
    moneda: "MXN", divisa: "USD", anterior: 201, recibido: 200, aplicado: 10,
    saldo: 0, fecha: pago.fecha_pago, parcialidad: 1, equivalencia: 0.05 };
  h.invoke.mockResolvedValueOnce(respuesta(cancelando)).mockResolvedValueOnce({ data: datos })
    .mockRejectedValueOnce(new Error("Sin respuesta")).mockResolvedValueOnce(respuesta(cancelando));
  const actualizar = montar({ pagos: [{ ...pago, folio_rep: 21 }] });
  fireEvent.click(await screen.findByRole("button", { name: "Revisar sustitución de REP P21" }));
  const dialogo = within(await screen.findByRole("dialog", { name: "Seguimiento · REP P21 → P187" }));
  expect(await dialogo.findByText(/Cancelación en trámite · Acuse pendiente/)).toBeVisible();
  expect(dialogo.getByText("UUID original · P21")).toBeVisible();
  expect(dialogo.getByText("UUID sustituto · P187")).toBeVisible();
  expect(dialogo.queryByRole("checkbox")).toBeNull();
  h.movil = !movil;
  actualizar();
  fireEvent.click(dialogo.getByRole("button", { name: "Actualizar estado" }));
  expect(await dialogo.findByRole("alert")).toHaveTextContent("Sin respuesta");
  expect(dialogo.getByText(otro)).toBeVisible();
  expect(dialogo.queryByRole("button", { name: /Solicitar cancelación|Timbrar sustituto/ })).toBeNull();
  fireEvent.click(dialogo.getByText("Cerrar", { selector: "button" }));
  expect(await screen.findByText("REP P21 → P187 · Cancelación del original en trámite")).toBeVisible();
  expect(h.invoke.mock.calls.map(([, args]) => args.body.sustitucion)).toEqual(["estados", "vista", "consultar", "estados"]);
});

it("retira la autorización si el historial detecta una solicitud iniciada en otra sesión", async () => {
  const cliente = new QueryClient();
  const emitido = { ...pendiente, fase: "emitido", folio: "P187" } as const;
  h.invoke.mockResolvedValueOnce(respuesta(emitido))
    .mockResolvedValueOnce({ data: { original: pendiente.original, revision: "r1", factura, sustituto: otro, fase: "emitido",
      moneda: "MXN", divisa: "USD", anterior: 201, recibido: 200, aplicado: 10,
      saldo: 0, fecha: pago.fecha_pago, parcialidad: 1, equivalencia: 0.05 } })
    .mockResolvedValueOnce(respuesta({ ...emitido, fase: "cancelando" }));
  montar({}, cliente);
  fireEvent.click(await screen.findByRole("button", { name: "Revisar sustitución de REP P42" }));
  fireEvent.click(await screen.findByRole("checkbox"));
  expect(screen.getByText("Solicitar cancelación del original")).toBeEnabled();
  await cliente.invalidateQueries();
  expect(await screen.findByRole("alert")).toHaveTextContent("Cambió el estado");
  expect(screen.queryByText("Solicitar cancelación del original")).toBeNull();
  expect(screen.getByText("Actualizar estado")).toBeEnabled();
  expect(h.invoke.mock.calls.map(([, args]) => args.body.sustitucion)).toEqual(["estados", "vista", "estados"]);
});

it("omite el folio nuevo en el diálogo hasta que la revisión identifica un UUID sustituto", async () => {
  h.invoke.mockResolvedValueOnce(respuesta({ ...pendiente, fase: "emitido", folio: "P187" }))
    .mockResolvedValueOnce({ data: { original: pendiente.original, revision: "r1", factura, sustituto: null, fase: "emitiendo",
      moneda: "MXN", divisa: "USD", anterior: 201, recibido: 200, aplicado: 10,
      saldo: 0, fecha: pago.fecha_pago, parcialidad: 1, equivalencia: 0.05 } });
  montar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar sustitución de REP P42" }));
  const dialogo = within(await screen.findByRole("dialog", { name: "Seguimiento · REP P42" }));
  expect(await dialogo.findByRole("button", { name: "Actualizar estado" })).toBeVisible();
  expect(dialogo.queryByText(/P187/)).toBeNull();
  expect(dialogo.queryByRole("checkbox")).toBeNull();
});

it.each([{ organization_id: otro }, { factura_id: otro }])("descarta datos de otro ámbito y conserva los importes", async ajeno => {
  h.invoke.mockResolvedValueOnce({ data: { ...respuesta(pendiente).data, ...ajeno } });
  montar();
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron consultar las sustituciones");
  expect(screen.getByText("MXN 200.00")).toBeVisible();
  expect(screen.getByText("USD 10.00")).toBeVisible();
  expect(screen.queryByText(/No vuelvas a timbrar/)).toBeNull();
  const menu = await abrirMenu();
  expect(menu.getByText("Estado de sustitución por verificar")).toBeVisible();
  expect(menu.queryByRole("menuitem", { name: /Cancelar REP|Sustituir REP|Revisar sustitución/ })).toBeNull();
});

it("no asigna la sustitución de un UUID anterior al REP que hoy muestra el cobro", async () => {
  h.invoke.mockResolvedValueOnce(respuesta(
    { ...pendiente, original: otro, fase: "emitido", folio: "P99" },
    { ...pendiente, pago_id: otroPago.id, original: otroPago.uuid_rep },
  ));
  montar({ pagos: [otroPago, pago] });
  await screen.findByRole("button", { name: "Revisar sustitución de REP P41" });
  expect(screen.queryByText(/P99/)).toBeNull();
  const fila = within(screen.getByRole("row", { name: /P42/ }));
  fireEvent.keyDown(fila.getByRole("button", { name: "Más acciones del pago" }), { key: "Enter" });
  expect(await screen.findByText("Estado de sustitución por verificar")).toBeVisible();
  expect(screen.queryByRole("menuitem", { name: /Cancelar REP|Sustituir REP|Revisar sustitución/ })).toBeNull();
});

it("reintenta solo la lectura fallida y recupera el menú ordinario cuando no hay sustituciones", async () => {
  h.invoke.mockResolvedValueOnce({ error: new Error("Sin conexión") }).mockResolvedValueOnce(respuesta());
  montar();
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  const menu = await abrirMenu();
  expect(menu.getByRole("menuitem", { name: "Cancelar REP ante el SAT" })).toBeVisible();
  expect(menu.getByRole("menuitem", { name: "Sustituir REP" })).toBeVisible();
  expect(h.invoke.mock.calls).toEqual(Array(2).fill(["facturapi-cancelar-rep", solicitud]));
});

it.each([{ soloLectura: true }, { canEdit: false }])("respeta la consulta sin permisos de edición %o", props => {
  montar(props);
  expect(screen.getByRole("group", { name: "Documentos del REP P42" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Más acciones del pago" })).toBeNull();
  expect(h.invoke).not.toHaveBeenCalled();
});

it("omite la lectura si no hay REP vigente elegible de esta factura y empresa", () => {
  const variantes = [{ estado_rep: "NoAplica" }, { rep_cancelado_en: "2026-06-06" }, { rep_cancellation_status: "verifying" },
    { factura_id: otro }, { organization_id: otro }, { uuid_rep: null }];
  montar({ pagos: variantes.map((cambios, i) => ({ ...pago, ...cambios, id: String(i) })) });
  expect(h.invoke).not.toHaveBeenCalled();
  expect(h.consultar).not.toHaveBeenCalled();
});

it("al timbrar desde la tabla, refresca el aviso sin cerrar el diálogo ni repetir la operación", async () => {
  const vista = { original: pendiente.original, revision: "r1", factura, sustituto: null,
    moneda: "MXN", divisa: "USD", anterior: 201, recibido: 200, aplicado: 10,
    saldo: 0, fecha: pago.fecha_pago, parcialidad: 1, equivalencia: 0.05 };
  h.invoke.mockResolvedValueOnce(respuesta())
    .mockResolvedValueOnce({ data: { ...vista, fase: "preparada" } })
    .mockResolvedValueOnce({ data: { ...vista, fase: "emitiendo" } })
    .mockResolvedValueOnce(respuesta(pendiente));
  const actualizar = montar();
  fireEvent.click(await (await abrirMenu()).findByRole("menuitem", { name: "Sustituir REP" }));
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Timbrar sustituto" }));
  await screen.findByText(/Sustitución por verificar/);
  expect(screen.getByRole("button", { name: "Actualizar estado" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Timbrar sustituto" })).toBeNull();
  expect(screen.getByRole("table", { hidden: true })).toBeInTheDocument();
  h.movil = true;
  actualizar();
  expect(screen.queryByRole("table", { hidden: true })).toBeNull();
  expect(screen.getByRole("button", { name: "Actualizar estado" })).toBeEnabled();
  fireEvent.click(screen.getByText("Cerrar", { selector: "button" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: "Revisar sustitución de REP P42" })).toBeVisible();
  expect(h.invoke.mock.calls.map(([, args]) => args.body.sustitucion)).toEqual(["estados", "vista", "timbrar", "estados"]);
});
