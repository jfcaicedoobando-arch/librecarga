// COM-01. Cada salida aparece una sola vez aunque se pierda el acuse.
import { scenarios, verifyCommission } from "./comisiones-lab.mjs";

for (const item of scenarios()) {
  const result = await verifyCommission(item);
  console.log("COM-01", item.rubro, result);
}
