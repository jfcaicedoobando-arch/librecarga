import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";
import LibrePaq from "../LibrePaq";
import { Movements } from "../BridgePanels";
import type { HistoryPreview } from "../bridge";

const mock = vi.hoisted(() => ({ org: "empresa-a", bridge: vi.fn() }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mock.org }) }));
vi.mock("@/hooks/shared/useDocumentTitle", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("../services/bridge", () => ({ bridge: mock.bridge }));

const cutoff = "2026-01-22";
const january = "2026-01-01";
const february = "2026-02-01";
const preview: HistoryPreview = {
  cutoff, month: january, total: 7, ready: 4, review: 2, cancelled: 1, openings: 1,
  newEvents: 3, queued: 2, unchanged: 2, deferred: 15,
  kinds: [{ kind: "sale", total: 2 }, { kind: "purchase", total: 5 }],
  issues: [{ issue: "Falta la referencia del XML para cotejo", total: 2 }],
};

function mount({ canManage = true, state = "paused", historyMonth = null }: {
  canManage?: boolean;
  state?: string;
  historyMonth?: string | null;
} = {}) {
  const cache = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
  mock.bridge.mockImplementation(async (_org, action, options) => {
    if (action === "status") {
      const batchOnly = !!historyMonth && options.batchOnly;
      return {
        canManage, batchOnly, events: [], total: batchOnly ? 5 : 60,
        history: historyMonth
          ? [{ action: "history_month", actor: "admin", reason: historyMonth, created_at: "2026-01-22T12:00:00Z" }]
          : [{ action: "history_all", actor: "admin", created_at: "2026-01-22T12:00:00Z" }],
        historyTotal: 1,
        link: { company: "LP-A", cutoff, state, history_month: historyMonth,
          conciliacion_2027: true, requested_cutoff: state === "connecting" ? january : null },
      };
    }
    if (action === "connect") {
      state = "paused";
      return { company: "LP-A" };
    }
    if (action === "resume") state = "active";
    if (action === "catalogs") return {
      accounts: [{ id: "a", code: "100", name: "Caja" }], parties: [], segments: [],
      mappings: [{ key: "cash:MXN", account_id: "a" }],
    };
    if (action === "seed") {
      historyMonth = null;
      return { count: 35 };
    }
    if (action === "seed-month") historyMonth = options.month;
    return { ...preview, month: options.month };
  });
  const tree = () => <QueryClientProvider client={cache}><MemoryRouter><LibrePaq /></MemoryRouter></QueryClientProvider>;
  const view = render(tree());
  return () => view.rerender(tree());
}

it("recupera el acuse del piloto sin solicitar otro código, preparar históricos ni reanudar", async () => {
  mount({ state: "connecting" });
  fireEvent.click(await screen.findByRole("button", { name: "Recuperar acuse de LibrePaq" }));
  await screen.findByRole("button", { name: "Activar sincronización" });
  expect(mock.bridge).toHaveBeenCalledWith(mock.org, "connect", { recoverReceipt: true, cutoff: january });
  expect(mock.bridge.mock.calls.some(([, action]) => ["seed", "seed-month", "resume", "sync"].includes(action))).toBe(false);
});

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const previewTitle = /Vista previa de enero 2026 · 7 movimientos/;
const actions = () => mock.bridge.mock.calls.map(([, action]) => action);
async function review() {
  fireEvent.click(await screen.findByRole("button", { name: "Consultar mes" }));
  return screen.findByText(previewTitle);
}
afterEach(() => {
  cleanup();
  mock.org = "empresa-a";
  mock.bridge.mockReset();
});

describe("Históricos de LibrePaq", () => {
  it("muestra el singular al revisar una sola operación del mes", async () => {
    mount();
    const query = await screen.findByRole("button", { name: "Consultar mes" });
    mock.bridge.mockResolvedValueOnce({
      ...preview, total: 1, ready: 1, review: 0, cancelled: 0, openings: 0,
      newEvents: 1, queued: 0, unchanged: 0, kinds: [{ kind: "sale", total: 1 }], issues: [],
    });
    fireEvent.click(query);
    expect(await screen.findByText("Vista previa de enero 2026 · 1 movimiento")).toBeVisible();
  });
  it("dirige una versión PDF con UUID al cotejo por XML y evita repetir el mismo fallo", () => {
    const source = {
      id: "p1", source: "F001", kind: "purchase", status: "failed", attempts: 1,
      reason: "LC_CFDI_REQUIRES_NEW_VERSION", poliza_id: null, created_at: cutoff,
    };
    const retry = vi.fn();
    const view = render(<Movements org="empresa-a" events={[source]} busy={false} retry={retry} />);
    expect(screen.getByText(/preparar de nuevo el mes para cotejar el XML/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reprocesar" })).toBeNull();
    view.rerender(<Movements org="empresa-a" events={[{ ...source, reason: "LC_UNAVAILABLE" }]} busy={false} retry={retry} />);
    click("Reprocesar");
    expect(retry).toHaveBeenCalledWith(source.id);
  });
  it("el contador ve motivos, bajas y aperturas sin preparar, activar ni enviar", async () => {
    mount({ canManage: false });
    await review();
    expect(screen.getByLabelText("Mes para revisar")).toHaveValue("01/2026");
    expect(screen.getByText("Sin incidencias")).toBeInTheDocument();
    expect(screen.getByText("Bajas")).toBeInTheDocument();
    expect(screen.getByText(/Aperturas incluidas · 1. Pendientes fuera del lote · 15/)).toBeInTheDocument();
    expect(screen.getByText(/Falta la referencia del XML/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Desglose por tipo/));
    expect(screen.getByText("Venta")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Preparar/ })).toBeNull();
    click("Actualizar vista previa");
    await screen.findByText(previewTitle);
    expect(actions()).toEqual(["status", "history-preview", "history-preview"]);
  });
  it("descarta la consulta anterior al cambiar de mes y prepara únicamente el mes revisado", async () => {
    mount();
    await review();
    const input = screen.getByLabelText("Mes para revisar");
    fireEvent.change(input, { target: { value: "12/2025" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Selecciona un mes a partir de enero 2026");
    expect(screen.queryByRole("button", { name: "Consultar mes" })).toBeNull();
    fireEvent.change(input, { target: { value: "02/2026" } });
    expect(screen.queryByRole("button", { name: /Preparar solo/ })).toBeNull();
    click("Consultar mes");
    fireEvent.click(await screen.findByRole("button", { name: "Preparar solo febrero 2026" }));
    expect(await screen.findByText(/Se preparó febrero 2026 en pausa/)).toHaveTextContent("Eventos nuevos · 3");
    expect(mock.bridge).toHaveBeenCalledWith("empresa-a", "history-preview", { month: february });
    expect(mock.bridge).toHaveBeenCalledWith("empresa-a", "seed-month", {
      month: february, historyMonth: null, cutoff,
    });
    expect(await screen.findByText(/Envíos limitados a febrero 2026/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Movimientos" })).toHaveAttribute("aria-selected", "true");
    expect(actions()).not.toContain("resume");
    expect(actions()).not.toContain("sync");
    expect(screen.queryByRole("button", { name: "Activar sincronización" })).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Configuración" }), { button: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Activar sincronización" }));
    await screen.findByRole("button", { name: "Pausar" });
    expect(mock.bridge).toHaveBeenCalledWith("empresa-a", "resume", { historyMonth: february, cutoff });
  });
  it("permite consultar con conexión activa y exige pausa al cambiar el alcance", async () => {
    mount({ state: "active" });
    await review();
    expect(screen.getByText(/Pausa la sincronización/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Preparar/ })).toBeNull();
  });
  it("filtra el lote activo y al volver a todos los eventos reinicia la página", async () => {
    mount({ historyMonth: january });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Movimientos" }), { button: 0 });
    click("Siguiente");
    await screen.findByText("Página 2 de 2");
    click("Ver solo el lote mensual");
    expect(await screen.findByText(/5 eventos del lote/)).toBeInTheDocument();
    expect(mock.bridge).toHaveBeenCalledWith("empresa-a", "status", { page: 0, historyPage: 0, batchOnly: true });
    expect(screen.queryByRole("button", { name: "Siguiente" })).toBeNull();
    click("Ver todos los movimientos");
    await screen.findByText("Página 1 de 2");
    click("Siguiente");
    fireEvent.click(await screen.findByRole("button", { name: "Anterior" }));
    expect(await screen.findByText("Página 1 de 2")).toBeInTheDocument();
    expect(actions().every((action) => action === "status")).toBe(true);
  });
  it("el contador verifica el historial mensual y sus equivalencias sin administrar el enlace", async () => {
    mount({ historyMonth: january, canManage: false });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Historial" }), { button: 0 });
    expect(await screen.findByText((_, el) => el?.tagName === "P" && /Lote mensual preparado · admin enero 2026/.test(el.textContent ?? ""))).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Equivalencias" }), { button: 0 });
    expect(await screen.findByText("100 · Caja")).toBeInTheDocument();
    expect(actions()).toEqual(["status", "catalogs"]);
  });
  it("quitar el límite en pausa exige confirmación y conserva la pausa", async () => {
    mount({ historyMonth: february });
    const remove = "Quitar límite y preparar todos los meses";
    fireEvent.click(await screen.findByRole("button", { name: remove }));
    expect(screen.getByText(/se enviarán todos los pendientes sin límite mensual/)).toBeInTheDocument();
    click("Cancelar");
    expect(actions()).toEqual(["status"]);
    click(remove);
    click("Confirmar todos los meses");
    await screen.findByText(/Se revisaron 35 movimientos/);
    expect(mock.bridge).toHaveBeenCalledWith("empresa-a", "seed", { historyMonth: february, cutoff });
    expect(actions()).not.toContain("resume");
    expect(screen.queryByText(/Envíos limitados/)).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Historial" }), { button: 0 });
    expect(await screen.findByText((_, el) => el?.tagName === "P" && /Históricos completos preparados · admin/.test(el.textContent ?? ""))).toBeInTheDocument();
  });
  it("oculta diagnósticos anteriores al cambiar de organización", async () => {
    const rerender = mount();
    await review();
    mock.org = "empresa-b";
    rerender();
    await screen.findByRole("button", { name: "Consultar mes" });
    expect(screen.queryByText(previewTitle)).toBeNull();
    expect(screen.queryByRole("button", { name: /Preparar solo/ })).toBeNull();
    await review();
    expect(mock.bridge).toHaveBeenCalledWith("empresa-b", "history-preview", { month: january });
  });
  it("descarta un diagnóstico obsoleto al fallar una segunda consulta o cambiar el corte", async () => {
    mount();
    await review();
    mock.bridge.mockRejectedValueOnce(new Error("No se pudo consultar la integración."));
    click("Actualizar vista previa");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo consultar");
    expect(screen.queryByRole("button", { name: /Preparar solo/ })).toBeNull();
    mock.bridge.mockResolvedValueOnce({ ...preview, cutoff: "2026-01-01" });
    click("Reintentar");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Cambió el periodo"));
    expect(screen.queryByRole("button", { name: /Preparar solo/ })).toBeNull();
    mock.bridge.mockResolvedValueOnce({ ...preview, total: 0 });
    click("Consultar mes");
    expect(await screen.findByText(/Sin movimientos para preparar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Preparar solo/ })).toBeNull();
  });

  it("muestra el rechazo esperado como aviso y deja volver a consultar el mes", async () => {
    mount();
    await screen.findByRole("button", { name: "Consultar mes" });
    mock.bridge.mockRejectedValueOnce(new ReglaNegocioError("Revisa la vinculación y la fecha de corte."));
    click("Consultar mes");
    const mensaje = await screen.findByText(/Revisa la vinculación y la fecha de corte/);
    expect(mensaje.closest('[role="status"]')).toBeVisible();
    expect(screen.queryByRole("button", { name: /Preparar solo/ })).toBeNull();
    click("Reintentar");
    expect(await screen.findByText(previewTitle)).toBeVisible();
    expect(actions()).toEqual(["status", "history-preview", "history-preview"]);
  });
});
