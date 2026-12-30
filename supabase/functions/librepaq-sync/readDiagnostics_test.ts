import { strict as assert } from "node:assert";
import { BridgeReadRejection, startBridgeReadDiagnostics, syncErrorBody } from "./readDiagnostics.ts";

Deno.test("el diagnostico de lectura admite solo acciones, fases y codigos acotados", () => {
  for (const action of ["seed-month", "share-close", "cron", "contenido privado", null]) {
    assert.equal(startBridgeReadDiagnostics(action), undefined);
  }
  const diagnostics = startBridgeReadDiagnostics("closing-detail")!;
  diagnostics.enter("access");
  diagnostics.recordDatabaseError({ code: "PGRST202", message: "detalle privado" });
  assert.deepEqual(diagnostics.context(), { action: "closing-detail", phase: "access", technical_code: "PGRST202" });
  diagnostics.enter("closing-detail");
  diagnostics.recordDatabaseError({ code: "valor privado", message: "detalle privado" });
  assert.deepEqual(diagnostics.context(), { action: "closing-detail", phase: "closing-detail" });
});

Deno.test("los rechazos esperados conservan error para clientes anteriores y agregan un codigo estable", () => {
  const error = new BridgeReadRejection("Actualiza el corte.", 409, "LC_BRIDGE_CLOSING_REVIEW_REQUIRED");
  assert.deepEqual(syncErrorBody(error), { error: "Actualiza el corte.", code: "LC_BRIDGE_CLOSING_REVIEW_REQUIRED" });
});
