import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { BandaKPIsEficiencia } from "../BandaKPIsEficiencia";
import { FINANCIAL_CRITERIA_APPROVAL } from "../../domain/financialMetrics/approvedCriteria";
import type { FinancialAnalysis } from "../../services/financialAnalysis";

describe("BandaKPIsEficiencia cause deduplication", () => {
  it("deduplicates identical SOURCE_UNOBSERVED details and lists queryIds once", () => {
    const analysis: FinancialAnalysis = {
      organizationId: "org-1",
      selectedMonth: "2026-10",
      currentBalanceReference: "2026-10-31",
      certification: "not-evaluated",
      numericEligible: false,
      policyApprovedAt: FINANCIAL_CRITERIA_APPROVAL.approvedAt,
      comparisonPeriods: [{ start: "2026-10-01", end: "2026-10-31" }],
      currencies: [
        {
          currency: "MXN",
          metrics: {
            dso: {
              status: "unavailable",
              causes: [
                { code: "SOURCE_UNOBSERVED", detail: "No se recibió esta fuente.", queryId: "02-coverage", basis: "observed-gap", affects: ["dso"] },
                { code: "SOURCE_UNOBSERVED", detail: "No se recibió esta fuente.", queryId: "04-close-history", basis: "observed-gap", affects: ["dso"] },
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
    expect(items[0]).toHaveTextContent("02-coverage, 04-close-history");
  });
});
