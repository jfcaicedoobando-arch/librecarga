import { describe, expect, it, vi } from "vitest";
import { totalesComisiones } from "@/features/portal-broker/domain/totalesComisiones";
import { liquidacionesPendientesBroker, listarBrokers, resumenComisionesBroker } from "..";

const { rows, consulta } = vi.hoisted(() => {
  const rows: Record<string, unknown[]> = {};
  const consulta = (tabla: string) => ({
    select() { return this; }, eq() { return this; }, order() { return this; },
    range: async (desde: number, hasta: number) => ({ data: rows[tabla].slice(desde, hasta + 1), error: null }),
  });
  return { rows, consulta };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: consulta, from: consulta } }));

describe("RC116-002/005 · integridad de liquidaciones", () => {
  it("conserva el historial pagado y separa lo que se debe recuperar", () => {
    expect(totalesComisiones([
      { estado: "Por recuperar", comision_mxn: 10, pagada: true },
      { estado: "Por recuperar", comision_mxn: 20, pagada: false },
      { estado: "Liquidada", comision_mxn: 0.03, pagada: true },
    ])).toEqual({ pendiente: 0, liquidado: 0, pagado: 10.03, recuperar: 10 });
  });

  it("alcanza el último broker con saldo y la última liquidación con su identidad", async () => {
    rows.crm_brokers = Array.from({ length: 501 }, (_, id) => ({ id }));
    rows.crm_brokers_comisiones_resumen = rows.crm_brokers.map((_, id) => ({ broker_id: id, devengado_mxn: id === 500 ? 10 : 0 }));
    rows.crm_brokers_liquidaciones_revision = Array.from({ length: 201 }, (_, i) => ({ broker: "Broker QA", total_mxn: i + 1 }));
    expect(await listarBrokers("A")).toHaveLength(501);
    expect((await resumenComisionesBroker()).at(-1)).toMatchObject({ broker_id: 500, devengado_mxn: 10 });
    const liquidaciones = await liquidacionesPendientesBroker("A");
    expect(liquidaciones.at(-1)).toMatchObject({ total_mxn: 201, broker: "Broker QA" });
    expect(liquidaciones.reduce((suma, l) => suma + l.total_mxn, 0)).toBe(20301);
  });
});
