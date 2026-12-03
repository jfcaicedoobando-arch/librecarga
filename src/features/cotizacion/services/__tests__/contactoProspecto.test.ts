import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  oportunidad: null as { lead_id: string | null } | null,
  lead: null as { contacto?: string | null; email?: string | null; telefono?: string | null } | null,
  vinculo: null as { contacto?: { nombre?: string | null; email?: string | null; telefono?: string | null; deleted_at?: string | null } | null } | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          if (table === "crm_oportunidades") return { data: state.oportunidad, error: null };
          if (table === "crm_leads") return { data: state.lead, error: null };
          if (table === "crm_oportunidad_contacto") return { data: state.vinculo, error: null };
          return { data: null, error: null };
        },
      };
      return chain;
    },
  },
}));

import { fetchContactoProspecto } from "../contactoProspecto";

describe("fetchContactoProspecto", () => {
  beforeEach(() => {
    state.oportunidad = null;
    state.lead = null;
    state.vinculo = null;
  });

  it("devuelve vacío si no hay oportunidad", async () => {
    expect(await fetchContactoProspecto(null)).toEqual({ contacto: "", email: "", telefono: "" });
  });

  it("usa crm_leads cuando tiene datos de contacto", async () => {
    state.oportunidad = { lead_id: "lead-1" };
    state.lead = { contacto: "Ana López", email: "ana@empresa.com", telefono: "5512345678" };
    expect(await fetchContactoProspecto("op-1")).toEqual({
      contacto: "Ana López",
      email: "ana@empresa.com",
      telefono: "5512345678",
    });
  });

  it("cae a crm_oportunidad_contacto cuando la oportunidad no tiene lead_id o faltan campos", async () => {
    state.oportunidad = { lead_id: null };
    state.vinculo = {
      contacto: { nombre: "Carlos Ruiz", email: "carlos@empresa.com", telefono: "5599887766", deleted_at: null },
    };
    expect(await fetchContactoProspecto("op-2")).toEqual({
      contacto: "Carlos Ruiz",
      email: "carlos@empresa.com",
      telefono: "5599887766",
    });
  });
});
