import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";
import LibrePaq from "../LibrePaq";
import { Journal } from "../Journal";

const fake = vi.hoisted(() => ({ org: "a", bridge: vi.fn() }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: fake.org }) }));
vi.mock("@/features/tesoreria/hooks/useOrigenBancario", () => ({
  useOrigenBancario: () => ({ proveedor: "Proveedor de prueba", cuenta: "Banco de prueba" }),
}));
vi.mock("@/features/tesoreria/hooks/useVinculosPdfPorMovimiento", () => ({ useVinculosPdfPorMovimiento: () => ({}) }));
vi.mock("@/hooks/shared/useDocumentTitle", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("../services/bridge", () => ({ bridge: fake.bridge }));

const bankId = "8b367bcf-49d4-4f91-bc70-762c8c2ca593";
const cutoff = "2026-01-01";
const link = { company: "Contador", state: "paused", rfc: "AAA010101AAA", cutoff, conciliacion_2027: true };
const evento = {
  id: crypto.randomUUID(), kind: "receipt", status: "retry", reference: "QA-27", attempts: 3,
  amount: "2000", currency: "USD", reason: "Pendiente de respuesta",
};
const datos = { canManage: false, link, events: [evento], history: [], total: 1, historyTotal: 0 };
const vista = {
  cutoff, month: "2026-10-01", total: 1, ready: 0, review: 1, cancelled: 0, openings: 0,
  newEvents: 1, queued: 0, unchanged: 0, deferred: 0, kinds: [], issues: [{ issue: "Revisar folio", total: 1 }],
};

function Destino() {
  const go = useNavigate();
  return <button onClick={() => go(-1)}>Regresar</button>;
}
function mostrar(path = "/") {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pantalla = () => (
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<LibrePaq />} />
          <Route path="*" element={<Destino />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(pantalla());
  return () => view.rerender(pantalla());
}
function tab(name: string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
}
const boton = (name: string | RegExp) => screen.getByRole("button", { name });
const acciones = () => fake.bridge.mock.calls.map(([, action]) => action);
beforeEach(() => {
  fake.org = "a";
  fake.bridge.mockImplementation((org: string, action: string, opts: { month: string }) => {
    if (action === "status") return datos;
    if (action === "history-preview") return { ...vista, month: opts.month };
    if (action === "detail") return {
      kind: "receipt", date: "2026-10-10", reference: "Referencia interna " + org, amount: 2000, currency: "USD", bankId,
    };
    if (action === "retry") return { queued: true };
    if (action === "resume") return { state: "active" };
    if (action === "reconciliation") return new Promise(() => undefined);
    throw Error("Acción inesperada");
  });
});
afterEach(() => {
  cleanup();
  fake.bridge.mockReset();
});

it("enfoca el evento con enlace de solo consulta al banco, sin cola, activación ni referencias a la vista", async () => {
  fake.bridge.mockResolvedValueOnce({ ...datos, link: { ...link, company: "lp-1" }, total: 1520, canManage: true })
    .mockResolvedValueOnce({ kind: "receipt", date: "2026-10-10", reference: "QA-27", amount: 100, currency: "MXN",
      rate: 1, bankId, uuid: evento.id, applications: [{ id: "ap-1", applied: 100, currency: "MXN" }] });
  mostrar("/?evento=" + evento.id);
  const destino = await screen.findByRole("link", { name: /Consultar estado en LibrePaq/ });
  expect(destino).toHaveAttribute("href",
    "https://librepaq.com/integraciones/librecarga?empresaBanco=lp-1&mesBanco=2026-10&cuentaOrigen=" + bankId);
  expect(screen.queryByText(/1520|TC 1/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Activar sincronización|Sincronizar ahora|Reprocesar/ })).toBeNull();
  expect(screen.getByText("UUID " + evento.id)).not.toBeVisible();
  fireEvent.click(screen.getByText("Referencias y aplicaciones"));
  expect(screen.getByText("UUID " + evento.id)).toBeVisible();
  expect(screen.getByText(/Aplicación ap-1/)).toHaveTextContent("100.00");
  expect(acciones()).toEqual(["status", "detail"]);
});

it("muestra el origen del pago y conserva la consulta de cuenta si la línea aún no está vinculada", async () => {
  fake.bridge.mockResolvedValueOnce({ ...datos, link: { ...link, company: "lp-1" } })
    .mockResolvedValueOnce({ kind: "payment", date: "2026-10-10", amount: 100, currency: "MXN",
      rate: 1, bankId, source: evento.id });
  mostrar("/?evento=" + evento.id);
  expect(await screen.findByText("Proveedor de prueba · Banco de prueba")).toBeVisible();
  expect(screen.getByRole("link", { name: /Revisar cuenta y periodo/ })).toBeVisible();
});

it("usa la fecha del movimiento cuando su referencia es un identificador interno", async () => {
  fake.bridge.mockResolvedValueOnce({ ...datos, events: [{ ...evento, reference: bankId, origin_day: "2026-10-09" }] });
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Movimientos");
  expect(boton(/2026-10-09/)).toBeVisible();
  expect(screen.queryByText(new RegExp(bankId))).toBeNull();
});

it("consulta octubre en pausa, abre la cuenta y recupera periodo, pestaña y movimiento al volver", async () => {
  mostrar();
  fireEvent.change(await screen.findByLabelText("Mes para revisar"), { target: { value: "10/2026" } });
  fireEvent.click(boton("Consultar mes"));
  await screen.findByText(/Vista previa de octubre/);
  expect(acciones()).toEqual(["status", "history-preview"]);
  expect(screen.getByText(/Los estados bancarios se comparten durante la pausa/)).toHaveTextContent(/acuse de cada versión/);
  expect(boton("Sincronizar ahora")).toBeDisabled();
  expect(screen.queryByRole("button", { name: /Activar sincronización/ })).toBeNull();
  expect(screen.getByText(/Solicita a un administrador que prepare/)).toBeVisible();
  tab("Movimientos");
  fireEvent.click(boton(/QA-27/));
  const ir = await screen.findByRole("link", { name: /Revisar cuenta y periodo/ });
  expect(ir).toHaveAttribute("href", "/tesoreria/conciliacion?cuenta=" + bankId + "&mes=2026-10");
  fireEvent.click(ir);
  fireEvent.click(boton("Regresar"));
  await screen.findByText(/Referencia interna a/);
  expect(screen.getByRole("tab", { name: "Movimientos" })).toHaveAttribute("aria-selected", "true");
  tab("Configuración");
  expect(screen.getByLabelText("Mes para revisar")).toHaveValue("10/2026");
  expect(acciones().every((a) => ["status", "history-preview", "detail"].includes(a))).toBe(true);
});

it("una suspensión técnica no se confunde con la pausa y requiere confirmar una activación diferida", async () => {
  fake.bridge.mockResolvedValueOnce({ ...datos, canManage: true, link: { ...link, remote_suspended: true } });
  mostrar();
  const abrir = await screen.findByRole("button", { name: "Revisar activación diferida" });
  expect(screen.queryByText(/se comparten durante la pausa/)).toBeNull();
  expect(screen.getByText(/Envíos suspendidos por LibrePaq/)).toBeVisible();
  expect(screen.getByText(/entrega de estados bancarios también está suspendida/)).toBeVisible();
  expect(boton("Sincronizar ahora")).toBeDisabled();
  fireEvent.click(abrir);
  expect(boton("Confirmar activación diferida")).toBeVisible();
  expect(boton("Conservar pausa")).toHaveFocus();
  fireEvent.click(boton("Conservar pausa"));
  expect(acciones()).toEqual(["status"]);
});

it("solo una segunda acción explícita solicita levantar la pausa con el alcance vigente", async () => {
  const history_month = "2026-10-01";
  fake.bridge.mockResolvedValueOnce({ ...datos, canManage: true, link: { ...link, history_month, suspended: true } });
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar activación diferida" }));
  expect(screen.queryByText(/se comparten durante la pausa/)).toBeNull();
  expect(screen.getByText(/Envíos suspendidos por LibreCarga/)).toBeVisible();
  expect(screen.getByText(/entrega de estados bancarios también está suspendida/)).toBeVisible();
  expect(acciones()).toEqual(["status"]);
  fireEvent.click(boton("Confirmar activación diferida"));
  await waitFor(() => expect(fake.bridge).toHaveBeenCalledWith("a", "resume", { historyMonth: history_month, cutoff }));
  expect(acciones()).not.toContain("sync");
});

it("un día anterior al inicio queda señalado y no consulta saldos fuera de alcance", async () => {
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Conciliación");
  const input = await screen.findByLabelText("Saldo al cierre del día");
  fireEvent.change(input, { target: { value: "31/12/2025" } });
  expect(screen.getByRole("alert")).toHaveTextContent(/entre el inicio/);
  expect(boton("Actualizar saldos")).toBeDisabled();
  expect(fake.bridge).not.toHaveBeenCalledWith("a", "reconciliation", { period: "2025-12-31", monthly: true });
});

it("al reprocesar en pausa conserva el estado y distingue la solicitud del acuse", async () => {
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Movimientos");
  expect(screen.getByText(/Intentos registrados · 3/)).toHaveTextContent("Reprocesar conserva la pausa");
  fireEvent.click(boton("Reprocesar"));
  await screen.findByText(/Se solicitó el reproceso/);
  expect(acciones()).toContain("retry");
  expect(acciones()).not.toContain("resume");
  expect(acciones()).not.toContain("sync");
});

it("distingue la apertura de agosto del inicio en enero y exige revisar el histórico sin enviar", async () => {
  const source = "opening:" + bankId;
  fake.bridge.mockResolvedValueOnce({ ...datos, events: [{ ...evento, source, status: "queued" }] })
    .mockResolvedValueOnce({ ...vista, month: cutoff, openings: 1 })
    .mockResolvedValueOnce({ source, date: "2026-08-06", reference: "Cuenta USD", bankId, kind: "receipt",
      amount: 2000, openAmount: 2000, currency: "USD", status: "queued", state: "active", rate: 20 });
  mostrar();
  expect(await screen.findByText(/Antes de activar, revisa cada apertura bancaria/)).toBeVisible();
  fireEvent.click(boton("Consultar mes"));
  expect(await screen.findByText(/Si hay aperturas bancarias/)).toBeVisible();
  tab("Movimientos");
  fireEvent.click(boton(/Apertura bancaria · QA-27/));
  expect(await screen.findByText("Apertura de la cuenta al 2026-08-06")).toBeVisible();
  expect(screen.getByText(/La integración empieza el 2026-01-01/)).toHaveTextContent("anterior al 2026-08-06");
  expect(screen.getByText(/conserva solo la evidencia/)).toBeVisible();
  expect(screen.queryByText(/Saldo pendiente al inicio/)).toBeNull();
  expect(screen.getByRole("link", { name: /Revisar cuenta y periodo/ })).toHaveAttribute(
    "href", "/tesoreria/conciliacion?cuenta=" + bankId + "&mes=2026-08",
  );
  expect(acciones()).toEqual(["status", "history-preview", "detail"]);
});

it("una apertura negativa cotejada solo con evidencia no solicita una póliza adicional", async () => {
  const source = "opening:" + bankId;
  fake.bridge.mockResolvedValueOnce({ ...datos, events: [{ ...evento, kind: "payment", source, status: "linked" }] })
    .mockResolvedValueOnce({ source, date: cutoff, reference: "Cuenta USD", bankId, kind: "payment",
      amount: 2000, openAmount: 2000, currency: "USD", status: "linked", state: "active", rate: 20 });
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Movimientos");
  fireEvent.click(boton(/Apertura bancaria con saldo negativo · QA-27/));
  expect(await screen.findByText(/LibrePaq cotejó el saldo sin generar otra póliza/)).toBeVisible();
  expect(screen.queryByText(/Confirma la póliza asociada/)).toBeNull();
  expect(screen.queryByText(/La integración empieza el/)).toBeNull();
  expect(acciones()).toEqual(["status", "detail"]);
});

it("muestra en Bancos el saldo nominal, el equivalente y la vigencia de las bajas sin crear otro cobro", async () => {
  const totals = { banks: 40000, revenue: 0, costs: 0, cxp: 0, cxc: 0 };
  fake.bridge.mockImplementation((_org, action, options) => {
    if (action === "status") return datos;
    if (action === "closing-detail") return { pageSize: 50, count: 1, rows: [{
      source: "opening:" + bankId, date: options.period, reference: "Cuenta USD", kind: "receipt",
      value: 40000, nominal: 2000, currency: "USD", rate: 20, event_id: evento.id,
    }] };
    if (options.metric) return [];
    return { expected: totals, actual: totals, closing: { cutoff, sources: 1, covered: 1, incomplete: 0,
      asOf: "2026-04-01T10:00:00Z", coverage: { pending: 0, blocked: 0, rejected: 0, unmapped: [] } } };
  });
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Conciliación");
  fireEvent.change(screen.getByLabelText("Saldo al cierre del día"), { target: { value: "31/08/2026" } });
  fireEvent.click(await screen.findByRole("button", { name: "Bancos" }));
  expect(await screen.findByText(/baja posterior al 2026-08-31/)).toBeVisible();
  expect(screen.getByText(/Saldo al cierre · Cuenta USD/)).toBeVisible();
  expect(screen.getByText(/USD 2,000.00 · TC 20/)).toBeVisible();
  expect(screen.getByText(/LibreCarga MXN 40,000.00/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Revisar Cuenta USD en Tesorería" })).toHaveAttribute(
    "href", "/tesoreria/conciliacion?cuenta=" + bankId + "&mes=2026-08",
  );
  expect(acciones().every(a => ["status", "closing-detail", "reconciliation"].includes(a))).toBe(true);
});

it("muestra avisos de conciliación y del auxiliar y permite volver a consultar", async () => {
  const totals = { banks: 0, revenue: 0, costs: 0, cxp: 0, cxc: 0 };
  let reintentarResumen = true;
  let reintentarAuxiliar = true;
  fake.bridge.mockImplementation(async (_org, action, options) => {
    if (action === "status") return datos;
    if (action === "closing-detail") {
      if (reintentarAuxiliar) {
        reintentarAuxiliar = false;
        throw new ReglaNegocioError("Revisa la fecha del auxiliar.");
      }
      return { pageSize: 50, count: 0, rows: [] };
    }
    if (options.metric) return [];
    if (reintentarResumen) {
      reintentarResumen = false;
      throw new ReglaNegocioError("Actualiza la fecha de corte.");
    }
    return { expected: totals, actual: totals, closing: { cutoff, sources: 0, covered: 0, incomplete: 0,
      asOf: "2026-04-01T10:00:00Z", coverage: { pending: 0, blocked: 0, rejected: 0, unmapped: [] } } };
  });
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Conciliación");
  expect((await screen.findByText("Actualiza la fecha de corte.")).closest('[role="status"]')).toBeVisible();
  fireEvent.click(boton("Reintentar"));
  fireEvent.click(await screen.findByRole("button", { name: "Bancos" }));
  expect((await screen.findByText("Revisa la fecha del auxiliar.")).closest('[role="status"]')).toBeVisible();
  fireEvent.click(boton("Reintentar"));
  expect(await screen.findByText("Sin fuentes en esta página.")).toBeVisible();
  expect(acciones().every(action => ["status", "reconciliation", "closing-detail"].includes(action))).toBe(true);
});

it("al revisar una reversión muestra solo la referencia del acuse y conserva la pausa", async () => {
  const movement = { ...evento, status: "approved", origin_state: "cancelled", poliza_id: "REV-009", reason: null };
  fake.bridge.mockResolvedValueOnce({ ...datos, events: [movement] })
    .mockResolvedValueOnce({
      date: cutoff, reference: "Pago anulado", currency: "USD", amount: 2000, status: "approved",
      state: "cancelled", kind: "receipt", polizaId: "REV-009", draft: { polizaId: "BORRADOR-PRIVADO" },
    });
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  tab("Movimientos");
  expect(screen.getByText("Póliza de reversión del acuse · REV-009")).toBeVisible();
  fireEvent.click(boton(/QA-27/));
  expect(await screen.findByText(/Confirma en LibrePaq qué pólizas están vigentes/)).toBeVisible();
  expect(screen.queryByText(/BORRADOR-PRIVADO/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Sincronizar ahora" })).toBeNull();
  expect(screen.getByText("Envíos contables en pausa")).toBeVisible();
  expect(acciones()).toEqual(["status", "detail"]);
});

it("conserva el recorrido de las empresas fuera del piloto", async () => {
  fake.bridge.mockResolvedValueOnce({ ...datos, link: { ...link, conciliacion_2027: false },
    events: [{ ...evento, source: "opening:" + bankId }] })
    .mockResolvedValueOnce({ ...vista, month: cutoff, openings: 1 });
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Consultar mes" }));
  await screen.findByText(/Aperturas incluidas/);
  expect(screen.queryByText(/Antes de activar, revisa cada apertura bancaria/)).toBeNull();
  expect(screen.queryByText(/se comparten durante la pausa/)).toBeNull();
  expect(screen.queryByText(/Si hay aperturas bancarias/)).toBeNull();
  tab("Movimientos");
  expect(boton(/Cobro · QA-27/)).toBeVisible();
  expect(acciones()).toEqual(["status", "history-preview"]);
});

it("un cambio de empresa no arrastra la pestaña, el mes ni la respuesta tardía de otra", async () => {
  const actualizar = mostrar();
  fireEvent.change(await screen.findByLabelText("Mes para revisar"), { target: { value: "10/2026" } });
  let resolver!: () => void;
  fake.bridge.mockImplementationOnce(() => new Promise((resolve) => { resolver = () => resolve(vista); }));
  fireEvent.click(boton("Consultar mes"));
  await screen.findByText("Consultando movimientos…");
  fake.org = "b";
  actualizar();
  await waitFor(() => expect(screen.getByLabelText("Mes para revisar")).toHaveValue("01/2026"));
  resolver();
  await waitFor(() => expect(fake.bridge).toHaveBeenCalledWith("b", "status", expect.any(Object)));
  expect(screen.queryByText(/Revisar folio/)).toBeNull();
  expect(screen.queryByText(/Vista previa de octubre/)).toBeNull();
});

it("actualizar el estado no activa envíos y el administrador puede pausar una conexión activa", async () => {
  const activa = { ...datos, canManage: true, link: { ...link, state: "active" } };
  fake.bridge.mockResolvedValueOnce(activa).mockResolvedValueOnce(activa).mockResolvedValueOnce({ state: "paused" });
  mostrar();
  fireEvent.click(await screen.findByRole("button", { name: "Actualizar datos" }));
  await waitFor(() => expect(acciones()).toEqual(["status", "status"]));
  fireEvent.click(boton("Pausar"));
  await waitFor(() => expect(acciones()).toContain("pause"));
  expect(acciones()).not.toContain("sync");
  expect(acciones()).not.toContain("resume");
});

it("reintenta equivalencias y el documento elegido sin cambiar la empresa ni pedir envíos", async () => {
  mostrar();
  await screen.findByLabelText("Mes para revisar");
  fake.bridge.mockRejectedValueOnce(new Error("Catálogo en espera"))
    .mockResolvedValueOnce({ accounts: [], parties: [], segments: [], mappings: [] });
  tab("Equivalencias");
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar consulta de equivalencias" }));
  await screen.findByText("Falta configurar equivalencias.");
  tab("Movimientos");
  fake.bridge.mockRejectedValueOnce(new Error("Documento en espera"));
  fireEvent.click(boton(/QA-27/));
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  await screen.findByText(/Referencia interna a/);
  expect(acciones().filter((a) => a !== "status")).toEqual(["catalogs", "catalogs", "detail", "detail"]);
  expect(fake.bridge).toHaveBeenLastCalledWith("a", "detail", { id: evento.id });
});

it("reintenta el auxiliar del mismo periodo y conserva su filtro al avanzar y volver", async () => {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const filas = Array.from({ length: 51 }, (_, i) => ({ reference: "Registro-" + (i + 1) }));
  fake.bridge.mockRejectedValueOnce(new Error("Consulta interrumpida"))
    .mockResolvedValueOnce(filas).mockResolvedValueOnce(filas.slice(50));
  render(<QueryClientProvider client={cache}>
    <Journal org="a" metric="exceptions" period="2026-10-31" />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar auxiliar" }));
  await screen.findByText(/Registro-50/);
  expect(screen.queryByText(/Registro-51/)).toBeNull();
  expect(boton("Anteriores")).toBeDisabled();
  fireEvent.click(boton("Siguientes"));
  await screen.findByText(/Registro-51/);
  expect(boton("Siguientes")).toBeDisabled();
  fireEvent.click(boton("Anteriores"));
  await screen.findByText(/Registro-50/);
  expect(fake.bridge.mock.calls.map(([, , opts]) => opts)).toEqual([0, 0, 1].map((page) =>
    ({ page, metric: "exceptions", period: "2026-10-31" })));
});
