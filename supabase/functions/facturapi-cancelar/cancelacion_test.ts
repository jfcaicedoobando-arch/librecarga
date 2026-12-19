import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  enrichCancelacionErrorMessage,
  verificarRelacionSustitutaSAT,
} from "./cancelacion.ts";

Deno.test("enrichCancelacionErrorMessage: detecta SAT caído (transient=true)", () => {
  const r = enrichCancelacionErrorMessage("El servicio de CancelacionSAT no esta disponible");
  assertEquals(r.transient, true);
  assertEquals(r.message.includes("SAT no está respondiendo"), true);
});

Deno.test("enrichCancelacionErrorMessage: detecta 'no cancelable' (transient=false)", () => {
  const r = enrichCancelacionErrorMessage("Esta factura está marcada como no cancelable por el SAT");
  assertEquals(r.transient, false);
  assertEquals(r.message.includes("Buzón Tributario"), true);
});

Deno.test("enrichCancelacionErrorMessage: mensaje genérico se preserva", () => {
  const r = enrichCancelacionErrorMessage("Otro error inesperado");
  assertEquals(r.transient, false);
  assertEquals(r.message, "Otro error inesperado");
});

Deno.test("verificarRelacionSustitutaSAT: valida relación 04 y no bloquea si retrieve falla", async () => {
  const okClient = {
    invoices: {
      retrieve: async () => ({
        related_documents: [{ relationship: "04", documents: ["uuid-orig-1"] }],
      }),
    },
  };
  assertEquals(await verificarRelacionSustitutaSAT(okClient, "sub-1", "UUID-ORIG-1"), { ok: true });

  const missingClient = {
    invoices: {
      retrieve: async () => ({ related_documents: [] }),
    },
  };
  const miss = await verificarRelacionSustitutaSAT(missingClient, "sub-1", "UUID-ORIG-1");
  assertEquals(miss.ok, false);

  const errorClient = {
    invoices: {
      retrieve: async () => {
        throw new Error("timeout");
      },
    },
  };
  assertEquals(await verificarRelacionSustitutaSAT(errorClient, "sub-1", "UUID-ORIG-1"), { ok: true });
});
