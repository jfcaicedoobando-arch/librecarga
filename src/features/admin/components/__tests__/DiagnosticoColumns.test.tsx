import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DataTable } from "@/components/shared/DataTable";
import type { AppLogRow } from "@/features/admin/hooks";
import { diagnosticoColumns } from "../DiagnosticoColumns";

const ROWS: AppLogRow[] = [
  {
    id: "log-1",
    ts: "2026-12-20T12:00:00Z",
    level: "error",
    fn: "sync_embarque",
    status_code: 502,
    latency_ms: 420,
    msg: "Timeout",
    payload: null,
    request_id: "req-12345678-abcd",
    organization_id: null,
    user_id: null,
  },
  {
    id: "log-2",
    ts: "2026-12-20T12:01:00Z",
    level: "info",
    fn: "health_check",
    status_code: null,
    latency_ms: null,
    msg: "OK",
    payload: null,
    request_id: null,
    organization_id: null,
    user_id: null,
  },
];

describe("DiagnosticoColumns", () => {
  it("DiagnosticoColumns renders status_code and latency_ms with tabular-nums and without font-mono", () => {
    render(<DataTable columns={diagnosticoColumns} data={ROWS} rowKey={(r) => r.id} />);
    const status = screen.getByText("502");
    const latency = screen.getByText("420");
    expect(status).toHaveClass("tabular-nums", "text-body-sm");
    expect(status).not.toHaveClass("font-mono");
    expect(latency).toHaveClass("tabular-nums", "text-body-sm");
    expect(latency).not.toHaveClass("font-mono");
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });
});
