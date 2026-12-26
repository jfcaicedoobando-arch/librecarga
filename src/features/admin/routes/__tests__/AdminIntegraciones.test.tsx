import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminIntegraciones from "../AdminIntegraciones";

const invoke = vi.hoisted(() => vi.fn());
const context = vi.hoisted(() => ({ loading: false, organizationId: null as string | null }));
vi.mock("@/lib/contexts/OrganizationContext", () => ({ useOrganization: () => context }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => ({ organizationId: "otra", assertCurrent: vi.fn() }),
}));
vi.mock("@/hooks/shared", () => ({ useDocumentTitle: vi.fn(), useDebounce: (value: string) => value }));

afterEach(() => {
  cleanup();
  invoke.mockReset();
  context.loading = false;
  context.organizationId = null;
});

function directory(state = "active", suspended = false, remoteSuspended = false, url = "/admin/integraciones") {
  let current = {
    org: "empresa", name: "Transportes Sierra", rfc: "BNO020202BB2", revision: 2,
    state, suspended, remoteSuspended, queued: 8, failed: 3, retryable: 2, alerts: ["delivery_failed"],
  };
  invoke.mockImplementation((_name, { body }) => {
    if (body.action === "adminList") {
      return { data: {
        rows: body.search === "ZZZ" ? [] : [current], total: body.search === "ZZZ" ? 0 : 1,
        summary: { linked: 1, active: 1, paused: 0, errors: 1, queued: 8, suspended: 0 },
      } };
    }
    if (body.action === "adminDetail") return { data: { item: current, history: [], alerts: [] } };
    if (body.action === "adminSuspend") current = { ...current, suspended: true, revision: current.revision + 1 };
    return { data: { ok: true, diagnosis: "OK" } };
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const panel = () => (
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={cache}><AdminIntegraciones /></QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(panel());
  return () => view.rerender(panel());
}

async function open() {
  fireEvent.click(await screen.findByRole("button", { name: "Ver integración de Transportes Sierra" }));
  const modal = within(screen.getByRole("dialog"));
  await modal.findByText("Bitácora administrativa");
  return modal;
}

describe("Integraciones del superadmin", () => {
  it("espera la organización activa antes de leer el directorio y un detalle enlazado", async () => {
    context.loading = true;
    const refresh = directory("active", false, false, "/admin/integraciones?org=empresa");
    expect(screen.getByRole("status")).toHaveTextContent("Consultando integraciones");
    expect(invoke).not.toHaveBeenCalled();
    context.organizationId = "otra";
    context.loading = false;
    refresh();
    expect(await screen.findByText("Bitácora administrativa")).toBeInTheDocument();
    expect(invoke.mock.calls.map(([, args]) => args.body.action).sort()).toEqual(["adminDetail", "adminList"]);
  });

  it("consulta indicadores por organización y exige confirmación y motivo sin cambiar el contexto activo", async () => {
    directory();
    const detail = await open();
    expect(detail.getByText("Hay envíos fallidos")).toBeInTheDocument();
    expect(detail.queryByText("Desvincular empresa")).toBeNull();
    expect(detail.queryByText("Aprobar")).toBeNull();
    fireEvent.click(detail.getByRole("button", { name: "Suspender envíos" }));
    const confirm = detail.getByRole("button", { name: "Confirmar suspensión" });
    expect(confirm).toBeDisabled();
    fireEvent.change(detail.getByLabelText("Motivo"), { target: { value: "Incidente operativo" } });
    fireEvent.click(confirm);
    await detail.findByRole("button", { name: "Reanudar envíos" });
    expect(invoke.mock.calls.filter(([, args]) => args.body.action === "adminSuspend")).toHaveLength(1);
    expect(invoke).toHaveBeenCalledWith("librepaq-sync", { body: {
      action: "adminSuspend", org: "empresa", revision: 2, requestId: expect.any(String), reason: "Incidente operativo",
    } });
    expect(detail.getByRole("button", { name: "Reintentar fallos técnicos" })).toBeDisabled();
  });

  it("al perder el acuse muestra el error y actualiza el estado sin repetir la acción", async () => {
    directory();
    const detail = await open();
    fireEvent.click(detail.getByRole("button", { name: "Suspender envíos" }));
    fireEvent.change(detail.getByLabelText("Motivo"), { target: { value: "Mantenimiento" } });
    invoke.mockResolvedValueOnce({ data: null, error: new Error("sin respuesta") });
    fireEvent.click(detail.getByRole("button", { name: "Confirmar suspensión" }));
    expect(await detail.findByRole("alert")).toHaveTextContent("Actualiza el estado antes de reintentar");
    expect(detail.queryByLabelText("Motivo")).toBeNull();
    const actions = invoke.mock.calls.map(([, args]) => args.body.action);
    expect(actions.filter(action => action === "adminSuspend")).toHaveLength(1);
    expect(actions.slice(-2).sort()).toEqual(["adminDetail", "adminList"]);
  });

  it("una suspensión de LibrePaq y la pausa del cliente no se pueden levantar desde LibreCarga", async () => {
    directory("paused", false, true);
    const detail = await open();
    expect(detail.getByText("Pausa del cliente")).toBeInTheDocument();
    expect(detail.getByText("Suspensión de LibrePaq")).toBeInTheDocument();
    expect(detail.queryByRole("button", { name: "Reanudar envíos" })).toBeNull();
    expect(detail.getByRole("button", { name: "Reintentar fallos técnicos" })).toBeDisabled();
    fireEvent.click(detail.getByRole("button", { name: "Ejecutar diagnóstico" }));
    fireEvent.click(detail.getByRole("button", { name: "Cancelar" }));
    expect(invoke.mock.calls.map(([, args]) => args.body.action)).toEqual(["adminList", "adminDetail"]);
  });

  it("una organización revocada conserva historial, la búsqueda no recicla datos de otra empresa", async () => {
    directory("revoked");
    const detail = await open();
    expect(detail.queryByText("Ejecutar diagnóstico")).toBeNull();
    fireEvent.click(detail.getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.change(screen.getByLabelText("Buscar organización o RFC"), { target: { value: "ZZZ" } });
    expect(await screen.findByText("Sin conexiones para esta búsqueda.")).toBeInTheDocument();
    expect(screen.queryByText("Transportes Sierra")).toBeNull();
  });

  it("si falla la consulta del detalle permite reintentar", async () => {
    directory();
    const baseImpl = invoke.getMockImplementation()!;
    let failOnce = true;
    invoke.mockImplementation((name, args) => {
      if (args.body.action === "adminDetail" && failOnce) {
        failOnce = false;
        return { data: null, error: new Error("timeout remoto") };
      }
      return baseImpl(name, args);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Ver integración de Transportes Sierra" }));
    const modal = within(screen.getByRole("dialog"));
    expect(await modal.findByText("No se pudo consultar la integración")).toBeInTheDocument();
    fireEvent.click(modal.getByRole("button", { name: "Reintentar" }));
    expect(await modal.findByText("Bitácora administrativa")).toBeInTheDocument();
    expect(invoke.mock.calls.filter(([, args]) => args.body.action === "adminDetail")).toHaveLength(2);
  });

  it("muestra ErrorStateInline al fallar el directorio y PaginationControls con múltiples páginas", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new Error("error directorio") });
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <MemoryRouter initialEntries={["/admin/integraciones"]}>
        <QueryClientProvider client={cache}><AdminIntegraciones /></QueryClientProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("No se pudieron consultar las integraciones")).toBeInTheDocument();
    invoke.mockResolvedValueOnce({ data: {
      rows: [{ org: "org-1", name: "Org 1", rfc: "AAA010101AAA", revision: 1, state: "active", suspended: false, remoteSuspended: false, queued: 0, failed: 0, retryable: 0, alerts: [] }],
      total: 30,
      summary: { linked: 30, active: 30, paused: 0, errors: 0, queued: 0, suspended: 0 },
    } });
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Página 1 de 2")).toBeInTheDocument();
    const nextBtn = screen.getByRole("button", { name: "Siguiente" });
    expect(nextBtn).toBeEnabled();
    invoke.mockResolvedValueOnce({ data: {
      rows: [{ org: "org-2", name: "Org 2", rfc: "BBB020202BBB", revision: 1, state: "active", suspended: false, remoteSuspended: false, queued: 0, failed: 0, retryable: 0, alerts: [] }],
      total: 30,
      summary: { linked: 30, active: 30, paused: 0, errors: 0, queued: 0, suspended: 0 },
    } });
    fireEvent.click(nextBtn);
    expect(await screen.findByText("Org 2")).toBeInTheDocument();
    invoke.mockResolvedValueOnce({ data: {
      rows: [{ org: "org-2", name: "Org 2", rfc: "BBB020202BBB", revision: 1, state: "active", suspended: false, remoteSuspended: false, queued: 0, failed: 0, retryable: 0, alerts: [] }],
      total: 30,
      summary: { linked: 30, active: 30, paused: 0, errors: 0, queued: 0, suspended: 0 },
    } });
    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(4));
  });
});
