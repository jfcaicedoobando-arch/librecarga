import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Reconciliation } from "../Reconciliation";
import { closingStatus, compareMetric } from "../closing";
import type { Closing, Comparison } from "../bridge";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../services/bridge", () => ({ bridge: request }));
afterEach(() => { cleanup(); request.mockReset(); });

const totals = { cxc: 30, cxp: 20, banks: 0, revenue: 100, costs: 58.16 };
const closing: Closing = {
  sources: 12, covered: 12, incomplete: 0, cutoff: "2025-01-01", closed: false, yearClosed: false,
  sharedAt: null, stale: false, canShare: true, asOf: "2025-05-04T01:02:03Z",
  coverage: { pending: 0, rejected: 0, linked: 10, approved: 2, blocked: 0, unmapped: [] },
};
const day = "2025-02-28";
const report: Comparison = { expected: totals, actual: totals, originPending: 0, closing };
const source = "67290ff4-e8dc-4255-8a68-52aaec81dd70";
const doc = { source, kind: "purchase", reference: "AB-01", value: 58.16, date: day, shipmentIds: [source],
  event_id: source, issue: null, ledger: { amount: 58.15, polizas: ["Diario-18"] } };

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<MemoryRouter><QueryClientProvider client={client}>
    <Reconciliation org="A" cutoff={closing.cutoff} />
  </QueryClientProvider></MemoryRouter>);
  fireEvent.change(screen.getByLabelText("Saldo al cierre del día"), { target: { value: "28/02/2025" } });
}
const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("Conciliación y cierre mensual", () => {
  it("un empate con información incompleta no se declara conciliado", () => {
    expect(closingStatus(report, day)).toEqual({ title: "Fin de mes · Saldos conciliados", pending: false });
    expect(closingStatus(report, "2025-02-01").title).toContain("parcial");
    expect(closingStatus({ ...report, closing: { ...closing, cutoff: "2025-02-02" } }, day).title).toContain("parcial");
    for (const change of [
      { covered: 11 }, { incomplete: 1 }, { sources: 0, covered: 0 }, { coverage: { ...closing.coverage, blocked: 1 } },
      { coverage: { ...closing.coverage, unmapped: ["cxp"] } },
    ]) expect(closingStatus({ ...report, closing: { ...closing, ...change } }, day).pending).toBe(true);
    expect(closingStatus({ ...report, closing: undefined }, day).pending).toBe(true);
    expect(closingStatus({ ...report, originPending: 1 }, day).pending).toBe(true);
    expect(compareMetric({ ...report, expected: { ...totals, banks: null } }, "banks").delta).toBeNull();
    expect(compareMetric({ ...report, actual: { ...totals, costs: 58.15 } }, "costs").delta).toBe(0.01);
  });

  it("abre ambos auxiliares con sus orígenes, paginación, centavos y documentos sin correspondencia", async () => {
    request.mockImplementation(async (_org, action, options) => {
      if (action === "closing-detail") return { pageSize: 1, count: 2, rows: options.page ? [
        { ...doc, kind: "sale", reference: "Otro", ledger: null, shipmentIds: [], shipmentId: source },
      ] : [doc] };
      return options.metric ? [] : report;
    });
    mount();
    await click("Costos facturados del mes");
    const area = await screen.findByRole("region", { name: /Auxiliar de LibreCarga/ });
    expect(within(area).getByText(/Póliza Diario-18/)).toBeVisible();
    expect(area).toHaveTextContent("0.01");
    expect(screen.getByRole("link", { name: "Abrir expediente" })).toHaveAttribute("href", "/embarques/"+source);
    expect(screen.getByRole("link", { name: "Abrir compra" })).toHaveAttribute("href", "/compras/facturas/"+source);
    await click("Más orígenes");
    expect(await screen.findByText(/Sin correspondencia/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Abrir factura" })).toHaveAttribute("href", "/facturacion/"+source);
    await click("Orígenes anteriores");
    await screen.findByText(/Póliza Diario-18/);
    await click("Actualizar saldos");
    expect(request).toHaveBeenCalledWith("A","closing-detail",{ period:day, metric:"costs", page:0 });
    expect(request.mock.calls.some(([,action]) => action === "share-close")).toBe(false);
  });

  it("permite revisar un faltante, reintentar y volver a propuestas sin autorizar escrituras", async () => {
    let reads = 0;
    const info = { ...closing, incomplete: 1, covered: 11, closed: true, canShare: false,
      coverage: { ...closing.coverage, rejected: 1, unmapped: ["banks"] } };
    request.mockImplementation(async (_org, action, options) => {
      if (action === "closing-detail") {
        if (!reads++) throw Error("Consulta interrumpida");
        return { rows: [{ ...doc, issue: "not_seeded" }], pageSize: 50, count: 1 };
      }
      return options.metric ? [] : { ...report, closing: info };
    });
    mount();
    await click("Revisar cobertura de origen");
    expect(await screen.findByRole("alert")).toHaveTextContent("Consulta interrumpida");
    await click("Reintentar");
    expect(await screen.findByText("Falta preparar este origen")).toBeVisible();
    expect(screen.getByText("Falta equivalencia")).toBeVisible();
    expect(screen.queryByText("Compartir corte")).toBeNull();
    expect(screen.getByText(/Periodo cerrado/)).toBeVisible();
    await click("Revisar propuestas");
    expect(await screen.findByText("Pendientes de revisión en LibrePaq")).toBeVisible();
  });

  it("comparte solo bajo petición, conserva la fecha y avisa si el corte cambió", async () => {
    let clicks = 0;
    request.mockImplementation(async (_org, action, options) => {
      if (action === "share-close" && !clicks++) throw Error("Se perdió el acuse");
      return options.metric ? [] : { ...report, closing: { ...closing, yearClosed:true,
        sharedAt: clicks >= 2 ? closing.asOf : null, stale: clicks >= 2 } };
    });
    mount();
    expect(await screen.findByText(/Ejercicio cerrado/)).toBeVisible();
    expect(clicks).toBe(0);
    await click("Compartir corte");
    expect(await screen.findByRole("alert")).toHaveTextContent("Se perdió el acuse");
    await click("Compartir corte");
    await waitFor(() => expect(screen.getByText(/Desactualizado/)).toBeVisible());
    expect(request).toHaveBeenCalledWith("A", "share-close", { period: day });
    expect(clicks).toBe(2);
  });

  it("reintenta la conciliación cuando falla la consulta inicial", async () => {
    let attempts = 0;
    request.mockImplementation(async (_org, _action, options) => {
      if (options.metric) return [];
      if (options.period === day && !attempts++) throw new Error("Sin conexión");
      return report;
    });
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión");
    await click("Reintentar");
    expect(await screen.findByText(/Saldos conciliados/)).toBeVisible();
    expect(attempts).toBe(2);
  });
});
