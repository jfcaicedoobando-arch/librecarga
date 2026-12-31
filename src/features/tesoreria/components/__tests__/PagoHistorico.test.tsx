import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "@/lib/query/queryClient";
import type { Linea } from "../../domain/evidencia";
import PagoHistorico from "../PagoHistorico";

const db = vi.hoisted(() => {
  const s = { role: "contador", organizationId: "org", userId: "persona", generation: 1,
    isCurrent: vi.fn(() => true), assertCurrent: vi.fn() };
  return { s, rpc: vi.fn(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn(), permite: true };
});
const sentry = vi.hoisted(() => ({
  addBreadcrumb: vi.fn(), captureException: vi.fn(), isEnabled: () => true,
}));
vi.mock("@sentry/react", () => sentry);
vi.mock("@/lib/observability/sentry/core", () => ({ initSentry: vi.fn(), isSentryReady: () => true }));
vi.mock("@/hooks/shared/usePermissions", () => ({
  usePermissions: () => ({ role: "contador", canPagarProveedor: db.permite }),
}));
vi.mock("@/lib/ui/appFeedback", () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => db.s, captureAuthDataScope: () => db.s,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: db.rpc, from: () => ({
    select: vi.fn().mockReturnThis(), eq: db.eq, is: vi.fn().mockReturnThis(), maybeSingle: db.maybeSingle,
  }) },
}));

const uuid = () => crypto.randomUUID();
const cuenta = uuid();
const factura = uuid();
const solicitud = uuid();
const linea: Linea = {
  id: uuid(), statementId: uuid(), version: 2, fecha: "2025-08-21", referencia: "SWIFT-QA", importe: -60435,
  saldo: 9565, archivo: "estado.pdf", concepto: "Transferencia", ocurrencia: 1, vinculos: [], revision: null,
};
const vista = {
  accion: "pago_historico", estado: "propuesta", version: "a".repeat(64), cuenta, linea: linea.id,
  statementId: linea.statementId, versionDocumento: 2, fecha: linea.fecha, factura, documento: "DEBIT-1263",
  folioInterno: "FP-QA2607", tercero: "Naviera", importe: 6403, moneda: "USD", tipoCambio: 16.9583,
  importeBanco: -60435, pendienteBanco: 60435, remanenteBanco: 54032,
  motivo: "Omisión en la transferencia", soporte: "Desglose de la orden SWIFT-QA",
  saldo: -63537.22, saldoFinal: -69940.22, cartera: 6403, carteraFinal: 0,
};
const acuse = { estado: "registrado", pago: uuid(), movimiento: uuid(), vinculo: uuid(), linea: linea.id,
  factura, importe: vista.importe, remanenteBanco: vista.remanenteBanco };
const ficha = { id: solicitud, version: "b".repeat(64), accion: "pago_historico", estado: "pendiente", datos: {}, resumen: vista };
const ok = (data: unknown) => ({ data, error: null });
const confirmar = "Confirmar registro y vínculo";
function montar(propuesta = false, l: Linea = linea, moneda = "USD", client = new QueryClient()) {
  const ruta = propuesta ? "/?linea=" + l.id + "&ag06=" + solicitud : "/";
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <QueryClientProvider client={client}>
        <PagoHistorico cuenta={cuenta} linea={l} moneda={moneda} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const clic = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const escribir = (nombre: string, value: string) => fireEvent.change(screen.getByLabelText(nombre), { target: { value } });
const autorizar = () => fireEvent.click(screen.getByRole("checkbox", { name: /Verifiqué la orden/ }));

beforeEach(() => {
  queryClient.clear();
  vi.clearAllMocks();
  db.permite = true;
  db.rpc.mockReset();
  db.s.isCurrent.mockReturnValue(true);
  db.maybeSingle.mockResolvedValue(ok({ id: factura }));
});

it("sólo registra el importe respaldado tras ver el saldo negativo, revisar la orden y confirmar", async () => {
  db.rpc.mockResolvedValueOnce(ok(vista)).mockResolvedValueOnce(ok(acuse));
  capturar();
  escribir("Importe del pago (USD)", "60435.01");
  expect(screen.getByRole("button", { name: "Revisar pago histórico" })).toBeDisabled();
  expect(db.rpc).not.toHaveBeenCalled();
  escribir("Importe del pago (USD)", "6403");
  clic("Revisar pago histórico");
  expect(await screen.findByRole("button", { name: confirmar })).toBeDisabled();
  expect(screen.getByText("USD -69,940.22")).toBeVisible();
  expect(screen.getByText("USD 54,032.00")).toBeVisible();
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org");
  expect(db.eq).toHaveBeenCalledWith("folio_interno", "FP-QA2607");
  const datos = { cuenta, linea: linea.id, statementId: linea.statementId, version: 2, factura, importe: 6403,
    tipoCambio: vista.tipoCambio, soporte: vista.soporte, motivo: vista.motivo };
  expect(db.rpc).toHaveBeenCalledWith("ag06_pago_historico", {
    p_org: "org", p_datos: datos, p_clave: null, p_version: null, p_revisado: false,
  });
  autorizar();
  clic(confirmar);
  expect(await screen.findByText(/Pago registrado y vinculado/)).toBeVisible();
  expect(db.rpc).toHaveBeenLastCalledWith("ag06_pago_historico", {
    p_org: "org", p_datos: datos, p_version: vista.version, p_clave: expect.any(String), p_revisado: true,
  });
  expect(db.rpc).toHaveBeenCalledTimes(2);
});

it("al abrir el enlace MCP sólo consulta, conserva los datos y autoriza con la versión de la propuesta", async () => {
  db.rpc.mockResolvedValueOnce(ok(ficha)).mockResolvedValueOnce(ok(acuse));
  montar(true);
  expect(await screen.findByRole("button", { name: confirmar })).toBeDisabled();
  expect(screen.getByText(/Naviera · FP-QA2607/)).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(db.rpc).toHaveBeenCalledTimes(1);
  autorizar();
  clic(confirmar);
  expect(await screen.findByText(/Pago registrado y vinculado/)).toBeVisible();
  expect(db.rpc).toHaveBeenLastCalledWith("ag06_propuesta", {
    p_id: solicitud, p_accion: "aprobar", p_version: ficha.version, p_factura: null,
  });
  expect(db.maybeSingle).not.toHaveBeenCalled();
});

it("requiere confirmar el rechazo de una propuesta sin registrar un pago", async () => {
  db.rpc.mockResolvedValueOnce(ok(ficha)).mockResolvedValueOnce(ok({ estado: "rechazada" }));
  montar(true);
  fireEvent.click(await screen.findByRole("button", { name: "Rechazar propuesta" }));
  expect(db.rpc).toHaveBeenCalledTimes(1);
  clic("Volver a revisar");
  expect(screen.getByRole("button", { name: confirmar })).toBeDisabled();
  clic("Rechazar propuesta");
  clic("Confirmar rechazo");
  expect(await screen.findByText(/Propuesta rechazada/)).toBeVisible();
  expect(db.rpc).toHaveBeenLastCalledWith("ag06_propuesta", expect.objectContaining({ p_accion: "rechazar" }));
});

it.each([{ versionDocumento: 1 }, { cuenta: uuid() }, { pendienteBanco: 5000 }, { remanenteBanco: 0 }])(
  "no acepta una propuesta obsoleta o de otra cuenta (%o)", async cambio => {
    db.rpc.mockResolvedValueOnce(ok({ ...ficha, resumen: { ...vista, ...cambio } }));
    montar(true);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("button", { name: confirmar })).not.toBeInTheDocument();
    expect(db.rpc).toHaveBeenCalledTimes(1);
  },
);

it("un cambio de sesión invalida la autorización", async () => {
  db.rpc.mockResolvedValueOnce(ok(ficha));
  montar(true);
  await screen.findByRole("button", { name: confirmar });
  autorizar();
  db.s.isCurrent.mockReturnValue(false);
  clic(confirmar);
  expect(db.rpc).toHaveBeenCalledTimes(1);
});

it("no reabre una decisión ya ejecutada", async () => {
  db.rpc.mockResolvedValueOnce(ok({ ...ficha, estado: "registrada" }));
  montar(true);
  expect(await screen.findByText(/ya registrado/)).toBeVisible();
  expect(screen.queryByRole("button", { name: confirmar })).not.toBeInTheDocument();
});

it("no ofrece pagos sobre abonos, sin documento o sin permiso", () => {
  montar(false, { ...linea, importe: 400 });
  montar(false, { ...linea, statementId: null });
  db.permite = false;
  montar(true);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(db.rpc).not.toHaveBeenCalled();
});

function capturar(moneda = "USD") {
  montar(false, linea, moneda);
  clic("Registrar pago histórico");
  escribir("Folio interno de la factura", vista.folioInterno);
  escribir("Importe del pago (" + moneda + ")", "6403");
  if (moneda === "USD") escribir("Tipo de cambio del pago", "16.9583");
  escribir("Orden o soporte de la remesa", vista.soporte);
  escribir("Motivo de la corrección", vista.motivo);
}

it("limpia la autorización al editar y revisa de nuevo antes de registrar en pesos", async () => {
  const pesos = { ...vista, moneda: "MXN", tipoCambio: 1 };
  db.rpc.mockResolvedValueOnce(ok(pesos)).mockResolvedValueOnce(ok(pesos));
  capturar("MXN");
  expect(screen.queryByLabelText("Tipo de cambio del pago")).not.toBeInTheDocument();
  clic("Ocultar");
  clic("Registrar pago histórico");
  clic("Revisar pago histórico");
  await screen.findByRole("button", { name: confirmar });
  autorizar();
  clic("Editar datos");
  expect(screen.getByLabelText("Importe del pago (MXN)")).toHaveValue("6403");
  clic("Revisar pago histórico");
  expect(await screen.findByRole("button", { name: confirmar })).toBeDisabled();
  expect(db.rpc).toHaveBeenLastCalledWith("ag06_pago_historico", expect.objectContaining({
    p_datos: expect.objectContaining({ tipoCambio: 1 }), p_revisado: false, p_clave: null,
  }));
});

it.each([
  { datos: ok(null), aviso: /Folio interno no encontrado/ },
  { datos: { data: null, error: { message: "privado" } }, aviso: /No se pudo consultar la factura/ },
])("bloquea la revisión ante una consulta de folio fallida o sin datos ($aviso)", async ({ datos, aviso }) => {
  db.maybeSingle.mockResolvedValueOnce(datos);
  capturar();
  clic("Revisar pago histórico");
  expect(await screen.findByRole("alert")).toHaveTextContent(aviso);
  expect(db.rpc).not.toHaveBeenCalled();
});

it.each([
  { respuesta: ok({ ...vista, factura: uuid() }), aviso: /La factura cambió/ },
  { respuesta: { error: { message: "MCP_EXISTENTE" } }, aviso: /Ya existe un pago/ },
  { respuesta: { error: { message: "privado" } }, aviso: /No se pudo verificar el resultado/ },
])("descarta la vista si otra factura o un conflicto impiden confirmar ($aviso)", async ({ respuesta, aviso }) => {
  db.rpc.mockResolvedValueOnce(respuesta);
  capturar();
  clic("Revisar pago histórico");
  expect(await screen.findByRole("alert")).toHaveTextContent(aviso);
  expect(screen.queryByRole("button", { name: confirmar })).not.toBeInTheDocument();
});

it("si el acuse tiene otro importe evita anunciar éxito y conserva la clave para recuperar el registro", async () => {
  db.rpc.mockResolvedValueOnce(ok(vista)).mockResolvedValueOnce(ok({ ...acuse, importe: 6402 })).mockResolvedValueOnce(ok(acuse));
  capturar();
  clic("Revisar pago histórico");
  await screen.findByRole("button", { name: confirmar });
  autorizar();
  clic(confirmar);
  expect(await screen.findByRole("alert")).toHaveTextContent(/El acuse no coincide/);
  expect(screen.queryByText(/Pago registrado y vinculado/)).not.toBeInTheDocument();
  clic(confirmar);
  expect(await screen.findByText(/Pago registrado y vinculado/)).toBeVisible();
  expect(db.rpc.mock.calls[2]).toEqual(db.rpc.mock.calls[1]);
});

it("no permite autorizar una propuesta MCP rechazada", async () => {
  db.rpc.mockResolvedValueOnce(ok({ ...ficha, estado: "rechazada" }));
  montar(true);
  expect(await screen.findByText(/Propuesta rechazada/)).toBeVisible();
  expect(screen.queryByRole("button", { name: confirmar })).not.toBeInTheDocument();
  expect(db.rpc).toHaveBeenCalledTimes(1);
});

it.each(["vencida", "desactualizada"])("muestra el aviso y bloquea una propuesta %s sin reportarla", async (estado) => {
  db.rpc.mockResolvedValueOnce(ok({ ...ficha, estado }));
  montar(true, linea, "USD", queryClient);
  expect(await screen.findByRole("alert")).toHaveTextContent(/La propuesta venció o cambió/);
  expect(screen.queryByRole("button", { name: confirmar })).not.toBeInTheDocument();
  expect(db.rpc).toHaveBeenCalledExactlyOnceWith("ag06_propuesta", expect.objectContaining({ p_accion: "detalle" }));
  await vi.waitFor(() => expect(sentry.addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({
    category: "react_query", message: "business_validation",
  })));
  expect(sentry.captureException).not.toHaveBeenCalled();
});

it("reporta un fallo técnico al consultar una propuesta", async () => {
  db.rpc.mockResolvedValueOnce({ data: null, error: { message: "TypeError: Failed to fetch" } });
  montar(true, linea, "USD", queryClient);
  expect(await screen.findByRole("alert")).toHaveTextContent(/No se pudo verificar el resultado/);
  expect(screen.queryByRole("button", { name: confirmar })).not.toBeInTheDocument();
  await vi.waitFor(() => expect(sentry.captureException).toHaveBeenCalledTimes(1));
});

const cargo = { ...linea, importe: -385 };
const anticipo = {
  ...vista, accion: "anticipo_proveedor", importe: 385, saldo: 5000, saldoFinal: 4615,
  pendienteBanco: 385, remanenteBanco: 0, numeroPartidas: 2, expediente: "ELIMP92295",
  anticipo: null, movimiento: null, vinculo: null,
  aplicaciones: [
    { factura, folio: "FP-QA2201", documento: "QA-2201", emision: "2025-08-24", fechaAplicacion: "2025-08-24",
      importe: 360, saldo: 360, saldoFinal: 0 },
    { factura: uuid(), folio: "FP-QA2202", documento: "QA-2202", emision: "2025-08-24", fechaAplicacion: "2025-08-26",
      importe: 25, saldo: 25, saldoFinal: 0 },
  ],
};
const propuestaAnticipo = { ...ficha, accion: "anticipo_proveedor", resumen: anticipo };
const acuseAnticipo = {
  estado: "registrado", linea: cargo.id, movimiento: uuid(), vinculo: uuid(), anticipo: uuid(),
  importe: 385, moneda: "USD", remanenteBanco: 0, numeroPartidas: 2, estadoEmbarque: "Cerrado",
};
const aplicar = "Confirmar aplicación del anticipo";

it("revisa las dos compras posteriores y confirma una sola vez con la versión de Tesorería", async () => {
  db.rpc.mockResolvedValueOnce(ok(propuestaAnticipo)).mockResolvedValueOnce(ok(acuseAnticipo));
  montar(true, cargo);
  expect(await screen.findByRole("button", { name: aplicar })).toBeDisabled();
  expect(screen.getByText(/FP-QA2201/)).toBeVisible();
  expect(screen.getByText(/FP-QA2202/)).toBeVisible();
  expect(screen.getByText(/puede cerrarse automáticamente/)).toBeVisible();
  expect(db.rpc).toHaveBeenCalledTimes(1);
  autorizar();
  clic(aplicar);
  expect(await screen.findByText(/Anticipo aplicado.*Cerrado/)).toBeVisible();
  expect(db.rpc).toHaveBeenCalledTimes(2);
  expect(db.rpc).toHaveBeenLastCalledWith("ag06_propuesta", {
    p_id: solicitud, p_accion: "aprobar", p_version: ficha.version, p_factura: null,
  });
});

it("reutiliza un anticipo ya vinculado y detecta un acuse con otro movimiento", async () => {
  const { movimiento, anticipo: id, vinculo } = acuseAnticipo;
  const resumen = { ...anticipo, movimiento, anticipo: id, vinculo, saldoFinal: 5000, pendienteBanco: 0 };
  db.rpc.mockResolvedValueOnce(ok({ ...propuestaAnticipo, resumen }))
    .mockResolvedValueOnce(ok({ ...acuseAnticipo, movimiento: uuid() }));
  montar(true, { ...cargo, vinculos: [{ id: vinculo, movimiento, importe: 385, motivo: "Orden confirmada" }] });
  expect(await screen.findByText(/Se conservarán el anticipo/)).toBeVisible();
  autorizar();
  clic(aplicar);
  expect(await screen.findByRole("alert")).toHaveTextContent(/El acuse no corresponde al anticipo/);
  expect(screen.queryByText(/Anticipo aplicado/)).not.toBeInTheDocument();
});

it.each([
  { importe: 384 }, { pendienteBanco: 386 }, { numeroPartidas: 1 },
  { aplicaciones: anticipo.aplicaciones.map(p => ({ ...p, factura })) },
  { aplicaciones: anticipo.aplicaciones.map(p => ({ ...p, fechaAplicacion: linea.fecha })) },
])("descarta un anticipo si la distribución no cuadra con el cargo o sus facturas (%o)", async cambio => {
  db.rpc.mockResolvedValueOnce(ok({ ...propuestaAnticipo, resumen: { ...anticipo, ...cambio } }));
  montar(true, cargo);
  expect(await screen.findByRole("alert")).toHaveTextContent(/El reparto del anticipo cambió/);
  expect(screen.queryByRole("button", { name: aplicar })).not.toBeInTheDocument();
  expect(db.rpc).toHaveBeenCalledTimes(1);
});

it("muestra el estado de un anticipo confirmado sin repetir su decisión", async () => {
  db.rpc.mockResolvedValueOnce(ok({ ...propuestaAnticipo, estado: "registrada" }));
  montar(true, cargo);
  expect(await screen.findByText(/Anticipo ya aplicado/)).toBeVisible();
  expect(screen.queryByRole("button", { name: aplicar })).not.toBeInTheDocument();
  expect(db.rpc).toHaveBeenCalledTimes(1);
});

it("distingue un anticipo del auxiliar pendiente de vínculo y permite rechazarlo", async () => {
  const resumen = { ...anticipo, anticipo: uuid(), movimiento: uuid(), saldoFinal: anticipo.saldo };
  db.rpc.mockResolvedValueOnce(ok({ ...propuestaAnticipo, resumen })).mockResolvedValueOnce(ok({ estado: "rechazada" }));
  montar(true, cargo);
  expect(await screen.findByText(/Se vinculará el anticipo existente/)).toBeVisible();
  clic("Rechazar propuesta");
  clic("Confirmar rechazo");
  expect(await screen.findByText(/Propuesta rechazada/)).toBeVisible();
  expect(db.rpc).toHaveBeenLastCalledWith("ag06_propuesta", expect.objectContaining({ p_accion: "rechazar" }));
});
