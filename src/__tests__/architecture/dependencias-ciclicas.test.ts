import { expect, it } from "vitest";
import { ciclosEstaticos } from "./helpers/sharedDependencyGraph";

it("no tiene ciclos entre imports estáticos de producción", () => {
  const ciclos = ciclosEstaticos(process.cwd()).map((ciclo) => ciclo.join(" → "));
  expect(ciclos, ciclos.join("\n")).toEqual([]);
}, 30_000);
