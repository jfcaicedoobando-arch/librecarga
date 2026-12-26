import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Amount, References } from "../BridgeBankLinks";
import { BatchStatus, SingleEvent } from "../BridgeEvent";
import { ConnectionSummary } from "../BridgeStatus";
import { EventDetail, Movements } from "../BridgePanels";
import { Journal } from "../Journal";

const bridgeMock = vi.hoisted(() => vi.fn());
vi.mock("../services/bridge", () => ({ bridge: bridgeMock }));

afterEach(() => {
  cleanup();
  bridgeMock.mockReset();
});

describe("Ronda 7 · contabilidad UI", () => {
  it("BridgeBankLinks Amount y References formatean fecha, TC y font-mono", () => {
    const { rerender } = render(
      <Amount data={{ date: "2026-10-10", reference: "F-1", amount: 50, currency: "USD", rate: 19.5 }} />,
    );
    expect(screen.getByText(/10\/10\/2026.*TC 19\.5000/)).toBeVisible();
    rerender(
      <Amount data={{ date: "2026-10-10", reference: "F-2", amount: 50, currency: "USD", rate: null }} />,
    );
    expect(screen.getByText(/10\/10\/2026.*TC N\/D/)).toBeVisible();
    render(
      <References data={{
        date: "2026-10-10", reference: "8b367bcf-49d4-4f91-bc70-762c8c2ca593", amount: 50, currency: "MXN", rate: 1,
        uuid: "u-1", relatedUuid: "u-2", bankId: "b-1",
      }} />,
    );
    expect(screen.getByText(/Referencia 8b367bcf/)).toHaveClass("font-mono");
    expect(screen.getByText("Relacionado con u-2")).toHaveClass("font-mono");
    expect(screen.getByText("Cuenta b-1")).toHaveClass("font-mono");
  });

  it("BridgePanels EventDetail y Movements formatean fechas y aplican font-mono y tabular-nums", async () => {
    bridgeMock.mockResolvedValue({
      kind: "payment", date: "2026-10-01", reference: "P-1", amount: 100, currency: "MXN", rate: 1,
      state: "cancelled", cancelledOn: "2026-10-05", paymentOn: "2026-10-02", reclassifiedOn: "2026-10-06",
      originalAmount: 100, coveredAmount: 100, coveredOn: "2026-10-03",
      commissions: [{ source: "not-a-uuid", amount: 25 }],
    });
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cache}>
        <MemoryRouter>
          <EventDetail org="org-1" id="evt-1" />
          <Movements
            org="org-1"
            busy={false}
            retry={vi.fn()}
            events={[
              { id: "e1", kind: "rep", source: "s1", status: "linked", attempts: 0, reason: null, poliza_id: null, created_at: "2026-10-01", origin_state: "active", origin_day: "2026-10-04" },
              { id: "e2", kind: "sale", source: "s2", status: "approved", attempts: 0, reason: null, poliza_id: "POL-9", created_at: "2026-10-01", origin_state: "cancelled", cancelled_on: "2026-10-07" },
            ]}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/al 03\/10\/2026/)).toBeVisible();
    expect(screen.getByText("Baja · 05/10/2026")).toBeVisible();
    expect(screen.getByText("Fecha del pago · 02/10/2026")).toBeVisible();
    expect(screen.getByText("Desvinculación · 06/10/2026")).toBeVisible();
    expect(screen.getByText(/Alta · 04\/10\/2026/)).toBeVisible();
    expect(screen.getByText(/Baja 07\/10\/2026/)).toBeVisible();
    expect(screen.getByText(/POL-9/)).toHaveClass("font-mono");
  });

  it("BridgeStatus ConnectionSummary y BridgeEvent BatchStatus formatean RFC, fecha y total", () => {
    render(
      <ConnectionSummary
        link={{ company: "LP", rfc: "AAA010101AAA", cutoff: "2026-01-15", state: "paused", suspended: true }}
        total={3}
        canManage
        run={{ mutate: vi.fn(), isPending: false, error: null, data: undefined }}
      />,
    );
    expect(screen.getByText("AAA010101AAA")).toHaveClass("font-mono");
    expect(screen.getByText(/Movimientos desde el 15\/01\/2026/)).toHaveClass("tabular-nums");
    render(
      <BatchStatus
        result={{ canManage: false, link: null, events: [], total: 2, historyTotal: 0, history: [] }}
        link={{ company: "LP", rfc: "AAA010101AAA", cutoff: "2026-01-15", state: "active" }}
      />,
    );
    expect(screen.getByText("2 eventos")).toHaveClass("tabular-nums");
  });

  it("SingleEvent, ConnectionSummary batchOnly y Journal sin uuid cubren ramas modificadas", async () => {
    bridgeMock.mockResolvedValue([]);
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={cache}>
        <MemoryRouter>
          <SingleEvent
            org="org-1"
            eventId="evt-1"
            link={{ company: "LP", rfc: "BBB010101BBB", cutoff: "2026-01-15", state: "active" }}
          />
          <ConnectionSummary
            link={{ company: "LP", rfc: "BBB010101BBB", cutoff: "2026-01-15", state: "active" }}
            total={1}
            batchOnly
            canManage={false}
            run={{ mutate: vi.fn(), isPending: false, error: null, data: undefined }}
          />
          <Journal org="org-1" metric="exceptions" period="2026-10-31" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText(/1 evento del lote/)).toHaveClass("tabular-nums");
    expect(await screen.findByText("Sin registros para esta consulta.")).toBeVisible();
  });
});
