import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { BandaKPIsEficiencia } from "../BandaKPIsEficiencia";
import type { FinancialAnalysis } from "../../services/financialAnalysis";

describe("BandaKPIsEficiencia cause deduplication", () => {
  it("deduplicates identical SOURCE_UNOBSERVED details and lists queryIds once", () => {
    const analysis: FinancialAnalysis = {
      organizationId: "org-1",
      selectedMonth: "2026-10",
      currentBalanceReference: "2026-10-31",
      certification: "not-evaluated",
      numericEligible: false,
      policyApprovedAt: "2026-10-13",
      comparisonPeriods: [{ start: "2026-10-01", end: "2026-10-31" }],
      currencies: [
        {
          currency: "MXN",
          metrics: {
            dso: {
              status: "unavailable",
              causes: [
                { code: "SOURCE_UNOBSERVED", detail: "No se recibió esta fuente.", queryId: "01-ar" as never, basis: "unobserved" },
                { code: "SOURCE_UNOBSERVED", detail: "No se recibió esta fuente.", queryId: "02-sales" as never, basis: "unobserved" },
              ],
            },
            dpo: { status: "unavailable", causes: [] },
            runway: { status: "unavailable", causes: [] },
          },
        },
      ],
    };

    render(<BandaKPIsEficiencia analysis={analysis} />);
    const items = screen.getAllByText(/No se recibió esta fuente\./);
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("01-ar, 02-sales");
  });
});
