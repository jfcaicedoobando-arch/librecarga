import { describe, it, expect } from "vitest";
import { equivalenteMxn } from "../carteraFx";

describe("equivalenteMxn with EUR", () => {
  it("converts EUR using tcEurMxn when valid (> 1)", () => {
    const res = equivalenteMxn(
      { MXN: 1000, USD: 100, otras: { EUR: 50 } },
      20,
      22,
    );
    expect(res.totalMxn).toBe(1000 + 2000 + 1100);
    expect(res.facturasSinTc).toBe(0);
  });

  it("counts EUR in facturasSinTc when tcEurMxn is missing or fallback (0)", () => {
    const res = equivalenteMxn(
      { MXN: 1000, USD: 0, otras: { EUR: 50 } },
      20,
      0,
    );
    expect(res.totalMxn).toBe(1000);
    expect(res.facturasSinTc).toBe(1);
  });
});
