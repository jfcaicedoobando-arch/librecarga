/**
 * Blinda Fase 1 item #5: ningún cast HIGH/CRITICAL en
 * `src/features/**\/services/**` sin marcador `// SAFE-CAST:`.
 */
import { describe, it, expect } from "vitest";
import { countSafeCastMarkers, debtKey, scanCasts } from "../../../scripts/lib/casts";
import { FROZEN_CAST_DEBT, FROZEN_SAFE_CAST_MARKERS } from "../../../scripts/lib/castsBaseline";

describe("Fase 1 #5 — casts en servicios de features", () => {
  it("0 casts HIGH o CRITICAL en src/features/**/services/**", () => {
    const hits = scanCasts(process.cwd()).filter(
      (h) =>
        /^src\/features\/[^/]+\/services\//.test(h.file) &&
        (h.severity === "HIGH" || h.severity === "CRITICAL"),
    );
    const detail = hits.map((h) => `  ${h.file}:${h.line} [${h.severity}] ${h.snippet}`).join("\n");
    expect(hits.length, `Casts sin SAFE-CAST:\n${detail}`).toBe(0);
  });

  it("auditoría global sigue en 0 HIGH/CRITICAL", () => {
    const all = scanCasts(process.cwd());
    const dangerous = all.filter((h) => h.severity === "HIGH" || h.severity === "CRITICAL");
    expect(dangerous.length).toBe(0);
  });

  it("deuda congelada de casts no tiene entradas obsoletas (solo puede encoger)", () => {
    const raw = scanCasts(process.cwd(), { includeFrozen: true }).filter(
      (h) => h.severity === "HIGH" || h.severity === "CRITICAL",
    );
    const actual = new Map<string, number>();
    for (const h of raw) {
      const k = debtKey(h.file, h.target);
      actual.set(k, (actual.get(k) ?? 0) + 1);
    }
    const obsoletas = Object.entries(FROZEN_CAST_DEBT)
      .filter(([k, n]) => (actual.get(k) ?? 0) < n)
      .map(([k, n]) => `${k}: ${actual.get(k) ?? 0} < ${n}`);
    expect(obsoletas, `Reduce FROZEN_CAST_DEBT en scripts/lib/castsBaseline.ts:\n${obsoletas.join("\n")}`).toEqual([]);
  });

  it("no aumenta el número de marcadores SAFE-CAST", () => {
    const markers = countSafeCastMarkers(process.cwd());
    expect(markers).toBeLessThanOrEqual(FROZEN_SAFE_CAST_MARKERS);
  });
});
