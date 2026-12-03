// @ts-nocheck — Deno runtime.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  FACTURA_A,
  request,
  withFixtureTransport,
} from "../cxc-recordatorio-destinatario/guardsFixtures.ts";
import { handleRecordatorioConfirmado } from "../_shared/recordatorio/handler.ts";

const CONFIRMADO_A = {
  organization_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  cliente_id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  contacto_id: "33333333-3333-3333-3333-333333333333",
  email: "anterior-a@example.test",
};

Deno.test("cxc-recordatorio-confirmar: OPTIONS preflight responde strict CORS", async () => {
  await withFixtureTransport(async ({ load }) => {
    const handler = await load("../cxc-recordatorio-confirmar/index.ts");
    const evil = await handler(new Request("https://example.test/", {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    }));
    assertEquals(evil.status, 200);
    assertEquals(evil.headers.get("Access-Control-Allow-Origin"), "null");

    const ok = await handler(new Request("https://example.test/", {
      method: "OPTIONS",
      headers: { Origin: "https://librecarga.com" },
    }));
    assertEquals(ok.status, 200);
    assertEquals(ok.headers.get("Access-Control-Allow-Origin"), "https://librecarga.com");
  });
});

Deno.test("cxc-recordatorio-confirmar: sin token válido responde 401", async () => {
  await withFixtureTransport(async ({ load }) => {
    const handler = await load("../cxc-recordatorio-confirmar/index.ts");
    const res = await handler(new Request("https://example.test/", {
      method: "POST",
      headers: { Origin: "https://librecarga.com" },
      body: JSON.stringify({ factura_id: FACTURA_A }),
    }));
    assertEquals(res.status, 401);
    assertEquals((await res.json()).error, "No autorizado");
  });
});

Deno.test("cxc-recordatorio-confirmar: payload sin confirmacion_version=2 responde 409", async () => {
  await withFixtureTransport(async ({ load }) => {
    const handler = await load("../cxc-recordatorio-confirmar/index.ts");
    const res = await handler(new Request("https://example.test/", {
      method: "POST",
      headers: { Authorization: "Bearer token-a", Origin: "https://librecarga.com" },
      body: JSON.stringify({ factura_id: FACTURA_A }),
    }));
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "CONFIRMACION_DESTINATARIO_REQUERIDA");
  });
});

Deno.test("handler: factura inexistente responde 404 y usuario sin rol cobranza responde 403", async () => {
  await withFixtureTransport(async ({ tables }) => {
    const notFound = await handleRecordatorioConfirmado(
      request("99999999-9999-4999-8999-999999999999", CONFIRMADO_A),
    );
    assertEquals(notFound.status, 404);
    assertEquals((await notFound.json()).error, "Factura no encontrada");

    tables.organization_members = [
      { id: "m-a", user_id: "user-a", organization_id: CONFIRMADO_A.organization_id, role: "vendedor" },
    ];
    const forbidden = await handleRecordatorioConfirmado(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(forbidden.status, 403);
    assertEquals((await forbidden.json()).error, "No autorizado para esta organización");
  });
});

Deno.test("handler: contacto alterado entre lectura inicial y envío aborta con 409 sin enviar correo", async () => {
  await withFixtureTransport(async ({ tables, delivery, controls }) => {
    delivery.enabled = true;
    let readsContactos = 0;
    controls.beforeRead = (table) => {
      if (table === "contactos_cliente") {
        readsContactos += 1;
        if (readsContactos === 2) {
          tables.contactos_cliente[0].email = "cambiado@example.test";
        }
      }
    };
    const res = await handleRecordatorioConfirmado(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "DESTINATARIO_CAMBIO");
    assertEquals(delivery.emails.length, 0);
    assertEquals(delivery.history.length, 0);
  });
});

Deno.test("cxc-recordatorio-confirmar: envía correo, registra historial después y tolera fallo de historial", async () => {
  await withFixtureTransport(async ({ load, delivery, calls }) => {
    delivery.enabled = true;
    const handler = await load("../cxc-recordatorio-confirmar/index.ts");

    const ok = await handler(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(ok.status, 200);
    assertEquals(await ok.json(), { ok: true, enviado_a: CONFIRMADO_A.email });
    assertEquals(delivery.emails.length, 1);
    assertEquals(delivery.history.length, 1);

    const idxMail = calls.findIndex((c) => c.path === "/fixture-mail");
    const idxHistory = calls.findIndex((c) => c.path === "/rest/v1/factura_recordatorios");
    assertEquals(idxMail > -1 && idxHistory > idxMail, true);

    // Si el historial falla tras enviar, la respuesta sigue siendo 200 para no inducir reenvío.
    delivery.historyStatus = 500;
    const okWithHistoryErr = await handler(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(okWithHistoryErr.status, 200);
    assertEquals(await okWithHistoryErr.json(), { ok: true, enviado_a: CONFIRMADO_A.email });
  });
});

Deno.test("handler: si el transporte de correo falla devuelve 500 y NO inserta historial", async () => {
  await withFixtureTransport(async ({ delivery }) => {
    delivery.enabled = true;
    delivery.status = 502;
    const res = await handleRecordatorioConfirmado(request(FACTURA_A, CONFIRMADO_A));
    assertEquals(res.status, 500);
    assertEquals(delivery.emails.length, 1);
    assertEquals(delivery.history.length, 0);
  });
});
