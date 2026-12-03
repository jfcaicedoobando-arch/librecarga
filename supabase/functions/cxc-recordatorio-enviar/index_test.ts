// @ts-nocheck — Deno runtime.
/**
 * R3 · P2 — cxc-recordatorio-enviar: pruebas conductuales reales sobre el
 * adaptador HTTP y la generación de `message_id` por ventana.
 */
import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  FACTURA_A,
  request,
  withFixtureTransport,
} from "../cxc-recordatorio-destinatario/guardsFixtures.ts";
import {
  messageIdRecordatorio,
  VENTANA_IDEMPOTENCIA_MS,
} from "../_shared/recordatorio/entrega.ts";

const CONFIRMADO_A = {
  organization_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  cliente_id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  contacto_id: "33333333-3333-3333-3333-333333333333",
  email: "anterior-a@example.test",
};

Deno.test("P2: messageIdRecordatorio es estable dentro de la misma ventana y cambia al cruzarla", () => {
  const base = VENTANA_IDEMPOTENCIA_MS * 100;
  const id1 = messageIdRecordatorio(FACTURA_A, "email", base + 1_000);
  const id2 = messageIdRecordatorio(FACTURA_A, "email", base + 59_000);
  const idNext = messageIdRecordatorio(FACTURA_A, "email", base + VENTANA_IDEMPOTENCIA_MS);
  assertEquals(id1, id2);
  assertNotEquals(id1, idNext);
  assertEquals(id1, `recordatorio-${FACTURA_A}-email-100`);
});

Deno.test("P2: el insert en factura_recordatorios ocurre DESPUÉS del envío exitoso", async () => {
  await withFixtureTransport(async ({ load, delivery, calls }) => {
    delivery.enabled = true;
    const handler = await load("../cxc-recordatorio-enviar/index.ts");
    const res = await handler(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, enviado_a: CONFIRMADO_A.email });
    assertEquals(delivery.emails.length, 1);
    assertEquals(delivery.history.length, 1);

    const idxMail = calls.findIndex((c) => c.path === "/fixture-mail");
    const idxHistory = calls.findIndex((c) => c.path === "/rest/v1/factura_recordatorios");
    assertEquals(idxMail > -1 && idxHistory > idxMail, true);
  });
});

Deno.test("P2: si el envío falla responde 500 y NO registra constancia falsa en factura_recordatorios", async () => {
  await withFixtureTransport(async ({ load, delivery }) => {
    delivery.enabled = true;
    delivery.status = 502;
    const handler = await load("../cxc-recordatorio-enviar/index.ts");
    const res = await handler(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(res.status, 500);
    assertEquals(delivery.emails.length, 1);
    assertEquals(delivery.history.length, 0);
  });
});

Deno.test("P2: fallo de registro tras envío exitoso devuelve 200 (evita reintento/duplicado)", async () => {
  await withFixtureTransport(async ({ load, delivery }) => {
    delivery.enabled = true;
    delivery.historyStatus = 500;
    const handler = await load("../cxc-recordatorio-enviar/index.ts");
    const res = await handler(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { ok: true, enviado_a: CONFIRMADO_A.email });
    assertEquals(delivery.emails.length, 1);
    assertEquals(delivery.history.length, 1);
  });
});

Deno.test("cxc-recordatorio-enviar: clientes legacy sin confirmacion_version=2 fallan cerrado con 409", async () => {
  await withFixtureTransport(async ({ load, delivery }) => {
    delivery.enabled = true;
    const handler = await load("../cxc-recordatorio-enviar/index.ts");
    const res = await handler(new Request("https://example.test/functions/v1/recordatorio", {
      method: "POST",
      headers: { Authorization: "Bearer token-a", Origin: "https://librecarga.com" },
      body: JSON.stringify({ factura_id: FACTURA_A, contacto_email: CONFIRMADO_A.email }),
    }));
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "CONFIRMACION_DESTINATARIO_REQUERIDA");
    assertEquals(delivery.emails.length, 0);
  });
});
