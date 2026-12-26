import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import LibrePaq from "../LibrePaq";
import { Equivalences } from "../Equivalences";
import { EventDetail } from "../BridgePanels";
import { difference } from "../bridge";
import { getRouteExcludedRoles, hasRouteAccess } from "@/lib/access/roleRouteMatrix";

const mock = vi.hoisted(() => ({ invoke: vi.fn(), org: "empresa-a" }));
vi.mock("@/hooks/shared/useOrgActiva", () => ({ useOrgActiva: () => ({ organizationId: mock.org }) }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthOperationScope: () => ({ organizationId: mock.org, assertCurrent: vi.fn() }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: mock.invoke } } }));
vi.mock("@/hooks/shared/useDocumentTitle", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  mock.invoke.mockReset();
});
const eventId = "3fb48fc6-0b13-400f-98a9-b9da8109b197";
const shipmentId = "f6e204c4-620f-498b-b633-fde21fc88e30";
function renderModule(manage: boolean, state = "paused", suspended = false, remote = false, path = "/") {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const amounts = { cxc: 10, cxp: 20, banks: 30, revenue: 40, costs: 50 };
  mock.invoke.mockImplementation((_name, { body }) => {
    if (body.action === "status") {
      return {
        data: {
          canManage: manage,
          link: { state, requested_cutoff: state === "connecting" ? "2025-01-01" : null, rfc: "XAXX010101000", cutoff: "2026-01-01", company: "LP-A", suspended, remote_suspended: remote },
          events: [{ id: "e1", kind: "sale", source: "F001", status: "rejected", reason: "Falta equivalencia" }],
          history: [],
          total: 1,
          historyTotal: 0,
        },
      };
    }
    if (body.action === "reconciliation" && !body.metric) {
      return { data: { originPending: 3, actual: amounts, expected: { ...amounts, cxc: 10.01 } } };
    }
    if (body.metric === "cxc") {
      return { data: [{ event_id: "e1", poliza_id: "pol_101", amount: 10, code: "105", shipment: "AEL001" }] };
    }
    if (body.metric === "costs") {
      return { data: [
        { reference: "Flete", uuid: "EXT-LC-" + "A".repeat(64) },
        { reference: "Nacional", uuid: "42d86516-0d06-4a3e-b909-73040db29149" },
      ] };
    }
    if (body.metric === "origin") {
      return { data: [{ event_id: "e3", kind: "accrual_income", reference: "EXP-03", status: "queued" }] };
    }
    if (body.action === "sync") return { data: { delivered: 0, failed: 0, outstanding: 1 } };
    if (body.metric === "exceptions") {
      return { data: [{ kind: "sale", status: "rejected", reason: "Falta equivalencia" }] };
    }
    if (body.action === "detail") {
      if (body.id === eventId) {
        return { data: {
          kind: "accrual_cost", status: "pending", date: "2026-02-04", reference: "Flete",
          amount: 60.19, currency: "USD", rate: 20, originalAmount: 100.19, coveredAmount: 40,
          allocations: [{ shipmentId, reference: "EXP-04", mode: "Marítimo", amount: 60.19 }],
        } };
      }
      return {
        data: { date: "2026-02-04", reference: "F001", amount: 10.01, currency: "MXN", rate: 1, uuid: "ABC-UUID" },
      };
    }
    return { data: { count: 1 } };
  });
  return render(
    <QueryClientProvider client={cache}>
      <MemoryRouter initialEntries={[path]}><LibrePaq /></MemoryRouter>
    </QueryClientProvider>,
  );
}
describe("Contabilidad · LibrePaq", () => {
  it.each(["commission", "commission_payment"])("vincula el soporte de %s con su origen exacto", async (kind) => {
    mock.invoke.mockResolvedValue({ data: {
      kind, status: "approved", polizaId: "AS-101", source: eventId, support: shipmentId, date: "2026-02-04",
      amount: 40, currency: "MXN", rate: 1, reference: "Pago",
      commissions: kind === "commission_payment" ? [{ source: shipmentId, amount: 40 }] : undefined,
    } });
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(<QueryClientProvider client={cache}><MemoryRouter>
      <EventDetail org={mock.org} id={eventId} />
    </MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Póliza del acuse · AS-101")).toBeVisible();
    expect(screen.getByText(/El acuse conserva la referencia/)).toHaveTextContent(/Confirma en LibrePaq qué pólizas están vigentes/);
    expect(screen.getByRole("link", { name: "Revisar comisión" })).toHaveAttribute(
      "href", "/comisiones?origen=" + (kind === "commission" ? eventId : shipmentId),
    );
    if (kind === "commission") {
      expect(screen.getByRole("link", { name: "Abrir factura del cobro" })).toHaveAttribute("href", "/facturacion/" + shipmentId);
    } else {
      expect(screen.getByRole("link", { name: "Revisar liquidación" })).toHaveAttribute(
        "href", "/comisiones?tab=liquidaciones&liquidacion=" + eventId,
      );
    }
  });
  it("llega al soporte de un evento fuera de página y explica el remanente", async () => {
    renderModule(false, "paused", false, false, "/contabilidad/librepaq?evento=" + eventId);
    expect(await screen.findByText(/Provisión de costo · Por aprobar/)).toBeVisible();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: /Activar sincronización|Sincronizar ahora|Reprocesar/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Ver todos los movimientos" })).toHaveAttribute("href", "/contabilidad/librepaq?seccion=movimientos");
    expect(screen.getByText(/Original .*100\.19.*Facturado .*40\.00/)).toBeVisible();
    expect(screen.getByRole("link", { name: "EXP-04" })).toHaveAttribute("href", `/embarques/${shipmentId}?tab=costos`);
    expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync", { body: { action: "detail", id: eventId, org: mock.org } });
  });
  it("ignora parámetros de evento inválidos sin consultar el detalle", async () => {
    renderModule(false, "active", false, false, "/contabilidad/librepaq?evento=../otra");
    expect(await screen.findByRole("tab", { name: "Configuración" })).toHaveAttribute("aria-selected", "true");
    expect(mock.invoke.mock.calls.some(([, args]) => args.body.action === "detail")).toBe(false);
  });
  it("limita la ruta a los perfiles autorizados", () => {
    const path = "/contabilidad/librepaq";
    expect(hasRouteAccess("contador", path)).toBe(true);
    expect(hasRouteAccess("admin", path)).toBe(true);
    expect(hasRouteAccess("admin_org", path)).toBe(true);
    expect(hasRouteAccess("super_admin", path)).toBe(false);
    expect(getRouteExcludedRoles(path)).toContain("super_admin");
    expect(hasRouteAccess("super_admin", "/admin/integraciones")).toBe(true);
    expect(hasRouteAccess("admin_org", "/admin/integraciones")).toBe(false);
    expect(hasRouteAccess("contador", "/admin/integraciones")).toBe(false);
    expect(hasRouteAccess("tesorero", path)).toBe(false);
    expect(getRouteExcludedRoles(path)).toContain("auxiliar_contable");
  });
  it.each(["LibreCarga", "LibrePaq"])("conserva la revisión durante la suspensión de %s", async (platform) => {
    renderModule(true, "active", platform === "LibreCarga", platform === "LibrePaq");
    expect(await screen.findByText(new RegExp("Envíos suspendidos por " + platform))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sincronizar ahora" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Desvincular empresa" })).toBeEnabled();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Movimientos" }), { button: 0 });
    fireEvent.click(await screen.findByRole("button", { name: /Venta · F001/ }));
    expect(await screen.findByText(/ABC-UUID/)).toBeInTheDocument();
  });
  it("conserva centavos y distingue falta de saldo de cero", () => {
    expect(difference(10.01, 10)).toBe(0.01);
    expect(difference(0.1, 0.2)).toBe(-0.1);
    expect(difference(0, null)).toBeNull();
    expect(difference(0, 0)).toBe(0);
  });
  it.each(["revoked", "active"])("relee la vinculación tras una sincronización fallida (%s)", async (state) => {
    renderModule(true, "active");
    const sync = await screen.findByRole("button", { name: "Sincronizar ahora" });
    mock.invoke.mockImplementation((_name, { body }) => body.action === "status"
      ? { data: { canManage: true, link: { state, company: "LP-A" }, events: [], history: [], total: 0 } }
      : { error: new Error("Error de sincronización") });
    fireEvent.click(sync);
    expect(await screen.findByText("No se pudo consultar LibrePaq.")).toBeInTheDocument();
    expect(mock.invoke.mock.calls.filter(([, args]) => args.body.action === "status")).toHaveLength(2);
    if (state === "revoked") {
      expect(await screen.findByRole("button", { name: "Vincular empresa" })).toBeInTheDocument();
      expect(sync).not.toBeInTheDocument();
    } else {
      expect(sync).toBeEnabled();
      expect(screen.queryByRole("button", { name: "Vincular empresa" })).toBeNull();
    }
  });
  it("A17 conserva el corte de la vinculación anterior al reconectar", async () => {
    renderModule(true, "revoked");
    const cutoff = await screen.findByLabelText("Fecha de inicio de la integración");
    expect(cutoff).toHaveAccessibleDescription(/Incluye los movimientos de ese día en adelante.*no activa los envíos ni cambia el expediente fiscal/);
    expect(cutoff).toHaveValue("01/01/2026");
    fireEvent.change(cutoff, { target: { value: "02/01/2026" } });
    expect(cutoff).toBeInvalid();
    fireEvent.change(cutoff, { target: { value: "01/01/2026" } });
    const code = "f".repeat(32);
    fireEvent.change(screen.getByLabelText("Código temporal de LibrePaq"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Vincular empresa" }));
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync", {
      body: { action: "connect", org: "empresa-a", code, cutoff: "2026-01-01" },
    }));
  });
  it("amplía el período sin adelantar el corte original", async () => {
    renderModule(true, "revoked");
    const cutoff = await screen.findByLabelText("Fecha de inicio de la integración");
    fireEvent.change(cutoff, { target: { value: "01/02/2026" } });
    expect(cutoff).toBeInvalid();
    fireEvent.change(cutoff, { target: { value: "01/01/2025" } });
    const code = "f".repeat(32);
    fireEvent.change(screen.getByLabelText("Código temporal de LibrePaq"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Vincular empresa" }));
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync", {
      body: { action: "connect", org: "empresa-a", code, cutoff: "2025-01-01" },
    }));
  });
  it("mantiene la fecha del intento pendiente aunque se pierda el acuse", async () => {
    renderModule(true, "connecting");
    const cutoff = await screen.findByLabelText("Fecha de inicio de la integración");
    expect(cutoff).toHaveAttribute("readonly");
    expect(cutoff).toHaveValue("01/01/2025");
    const code = "a".repeat(32);
    fireEvent.change(screen.getByLabelText("Código temporal de LibrePaq"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Vincular empresa" }));
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync", {
      body: { action: "connect", org: "empresa-a", code, cutoff: "2025-01-01" },
    }));
  });
  it("el contador puede consultar la conexión pausada sin activarla", async () => {
    renderModule(false);
    expect(await screen.findByRole("button", { name: "Sincronizar ahora" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Activar sincronización" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Desvincular empresa" })).toBeNull();
  });
  it("preparar históricos no activa la sincronización y permite revisar el documento", async () => {
    renderModule(true);
    fireEvent.click(await screen.findByRole("button", { name: /Preparar históricos/ }));
    expect(mock.invoke.mock.calls.some(([, options]) => options.body.action === "seed")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar todos los meses" }));
    await waitFor(() => expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync", {
      body: { action: "seed", org: "empresa-a", historyMonth: null, cutoff: "2026-01-01" },
    }));
    fireEvent.click(await screen.findByRole("button", { name: /Venta · F001/ }));
    expect(await screen.findByText(/ABC-UUID/)).toBeInTheDocument();
    expect(mock.invoke.mock.calls.some(([, options]) => options.body.action === "resume")).toBe(false);
    expect(mock.invoke.mock.calls.every(([, options]) => options.body.org === "empresa-a")).toBe(true);
  });
  it("exige confirmación al desvincular", async () => {
    renderModule(true);
    fireEvent.click(await screen.findByRole("button", { name: "Desvincular empresa" }));
    expect(mock.invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar desvinculación" }));
    await waitFor(() =>
      expect(mock.invoke).toHaveBeenCalledWith("librepaq-sync", { body: { action: "revoke", org: "empresa-a" } })
    );
  });
  it("distingue la referencia interna de una compra extranjera del UUID fiscal", async () => {
    renderModule(false, "active");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Conciliación" }), { button: 0 });
    fireEvent.click(await screen.findByRole("button", { name: "Costos facturados del mes" }));
    expect(await screen.findByText("Documento extranjero sin CFDI")).toBeInTheDocument();
    expect(screen.queryByText(/UUID EXT-LC-/)).toBeNull();
    expect(screen.getByText("UUID 42d86516-0d06-4a3e-b909-73040db29149")).toBeInTheDocument();
  });
  it("distingue los envíos sin acuse de las propuestas recibidas al cierre", async () => {
    renderModule(false, "active");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Conciliación" }), { button: 0 });
    expect(await screen.findByText("Envíos sin acuse en LibreCarga (3)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver envíos sin acuse" }));
    expect(await screen.findByText(/EXP-03/)).toBeInTheDocument();
    expect(screen.queryByText(/Falta equivalencia/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Revisar pendientes de cierre" }));
    expect(await screen.findByText(/Falta equivalencia/)).toBeInTheDocument();
  });
  it("una ejecución sin envíos conserva la advertencia de fallos pendientes", async () => {
    renderModule(true, "active");
    fireEvent.click(await screen.findByRole("button", { name: "Sincronizar ahora" }));
    expect(await screen.findByText(/Queda 1 envío fallido/)).toBeInTheDocument();
  });
  it("permite investigar excepciones, auxiliar, expediente y UUID del origen", async () => {
    renderModule(false, "active");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Conciliación" }), { button: 0 });
    expect(await screen.findByText(/Falta equivalencia/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cuentas por cobrar" }));
    expect(await screen.findByText(/pol_101/)).toBeInTheDocument();
    expect(screen.getByText(/AEL001/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver movimiento de LibreCarga" }));
    expect(await screen.findByText(/ABC-UUID/)).toBeInTheDocument();
  });
});

it("resuelve equivalencias por tipo, respeta el orden y marca destinos ausentes", async () => {
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  mock.invoke.mockResolvedValueOnce({ data: {
    accounts: [{ id: "1", code: "101", name: "Banco" }],
    parties: [],
    segments: [{ id: "1", code: "MAR", name: "Marítimo" }],
    mappings: [
      { key: "Flete", segment_id: "1" },
      { key: "Pago", account_id: "1" },
      { key: "Faltante", account_id: "otra", segment_id: "1" },
      { key: "Sin destino" },
    ],
  } });
  render(<QueryClientProvider client={cache}><Equivalences org="empresa-a" /></QueryClientProvider>);
  expect(await screen.findByText(/1 cuentas afectables · 0 terceros · 1 segmentos/)).toBeVisible();
  expect(screen.getAllByRole("definition").map((node) => node.textContent)).toEqual([
    "MAR · Marítimo", "101 · Banco", "Revisar destino", "Revisar destino",
  ]);
});
