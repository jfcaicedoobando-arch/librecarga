import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LibrePaq from "../LibrePaq";
import { Journal } from "../Journal";

const fake = vi.hoisted(() => ({ org: "a", bridge: vi.fn() }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: fake.org }) }));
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
function mostrar() {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pantalla = () => (
    <QueryClientProvider client={cache}>
      <MemoryRouter>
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

it("consulta octubre en pausa, abre la cuenta y recupera periodo, pestaña y movimiento al volver", async () => {
  mostrar();
  fireEvent.change(await screen.findByLabelText("Mes para revisar"), { target: { value: "2026-10" } });
  fireEvent.click(boton("Consultar mes"));
  await screen.findByText(/Vista previa de octubre/);
  expect(acciones()).toEqual(["status", "history-preview"]);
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
  expect(screen.getByLabelText("Mes para revisar")).toHaveValue("2026-10");
  expect(acciones().every((a) => ["status", "history-preview", "detail"].includes(a))).toBe(true);
});

it("una suspensión técnica no se confunde con la pausa y requiere confirmar una activación diferida", async () => {
  fake.bridge.mockResolvedValueOnce({ ...datos, canManage: true, link: { ...link, remote_suspended: true } });
  mostrar();
  const abrir = await screen.findByRole("button", { name: "Revisar activación diferida" });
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
  fireEvent.change(input, { target: { value: "2025-12-31" } });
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

it("un cambio de empresa no arrastra la pestaña, el mes ni la respuesta tardía de otra", async () => {
  const actualizar = mostrar();
  fireEvent.change(await screen.findByLabelText("Mes para revisar"), { target: { value: "2026-10" } });
  let resolver!: () => void;
  fake.bridge.mockImplementationOnce(() => new Promise((resolve) => { resolver = () => resolve(vista); }));
  fireEvent.click(boton("Consultar mes"));
  await screen.findByText("Consultando movimientos…");
  fake.org = "b";
  actualizar();
  await waitFor(() => expect(screen.getByLabelText("Mes para revisar")).toHaveValue("2026-01"));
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
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar consulta del documento" }));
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
