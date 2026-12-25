/**
 * Ola 2 · RN-8 — Todas las rutas de los portales (cliente, agente y broker)
 * comparten el mismo contenedor (`PortalPageShell`): así el ritmo vertical y el
 * encabezado no se reinventan por página.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIRS = [
  "src/features/portal/routes",
  "src/features/portal-agente/routes",
  "src/features/portal-broker/routes",
] as const;

describe("RN-8 · rutas de los portales con PortalPageShell", () => {
  for (const dir of DIRS) {
    describe(dir, () => {
      const archivos = readdirSync(dir).filter((f) => f.endsWith(".tsx"));

      it("hay rutas de portal que auditar", () => {
        expect(archivos.length).toBeGreaterThan(0);
      });

      for (const f of archivos) {
        it(`${f} usa PortalPageShell`, () => {
          const src = readFileSync(join(dir, f), "utf8");
          expect(src.includes("PortalPageShell")).toBe(true);
        });
      }
    });
  }
});
