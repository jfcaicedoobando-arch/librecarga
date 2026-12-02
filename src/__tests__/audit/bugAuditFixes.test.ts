import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/lib/date/mx", () => ({ hoyMx: () => "2026-10-15" }));

import { resolveEffectiveRole } from "@/lib/auth/effectiveRole";
import { listarTarifasParaPricing } from "@/features/crm/services/pricing/tarifasParaPricing";
import { fetchCosteoTarifas } from "@/features/costeo/services/tarifas/queries";
import { parseCfdi } from "../../../supabase/functions/_shared/cfdiParser";

describe("Correcciones auditoría de bugs", () => {
  beforeEach(() => {
    mock.resetResults();
    mock.tableCalls.length = 0;
  });

  it("#24.1 resolveEffectiveRole mantiene precedencia única y blinda super_admin", () => {
    expect(resolveEffectiveRole("super_admin", "operador")).toBe("super_admin");
    expect(resolveEffectiveRole("operador", "admin_org")).toBe("admin_org");
    expect(resolveEffectiveRole("operador", "super_admin")).toBe("operador");
    expect(resolveEffectiveRole(null, "super_admin")).toBeNull();
    expect(resolveEffectiveRole("vendedor", null)).toBe("vendedor");
  });

  it("#23.2 listarTarifasParaPricing filtra por organizationId e incluye vigente_hasta IS NULL", async () => {
    mock.setTableResult("costeo_tarifas", { data: [], error: null });
    await listarTarifasParaPricing("org-1");
    const call = mock.tableCalls.find((c) => c.table === "costeo_tarifas");
    expect(call?.opArgs).toContainEqual(["organization_id", "org-1"]);
    expect(call?.opArgs).toContainEqual(["vigente_hasta.is.null,vigente_hasta.gte.2026-10-15"]);
  });

  it("#23.5 fetchCosteoTarifas con estado='vigente' incluye vigente_hasta IS NULL", async () => {
    mock.setTableResult("costeo_tarifas", { data: [], error: null });
    await fetchCosteoTarifas("org-1", { estado: "vigente" });
    const call = mock.tableCalls.find((c) => c.table === "costeo_tarifas");
    expect(call?.opArgs.some((a) => String(a[0]).includes("vigente_hasta.is.null,vigente_hasta.gte."))).toBe(true);
  });

  it("#22.5 parseCfdi soporta atributos XML con comillas simples", () => {
    const xml = `<?xml version='1.0' encoding='UTF-8'?>
<cfdi:Comprobante xmlns:cfdi='http://www.sat.gob.mx/cfd/4' Version='4.0' Folio='12' Fecha='2026-01-01T10:00:00' SubTotal='100.00' Total='116.00' Moneda='MXN'>
  <cfdi:Emisor Rfc='ACM010101AAA' Nombre='ACME' RegimenFiscal='601'/>
  <cfdi:Receptor Rfc='XAXX010101000' Nombre='PUBLICO'/>
  <cfdi:Conceptos><cfdi:Concepto Descripcion='Flete' Importe='100.00'/></cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados='16.00' TotalImpuestosRetenidos='0.00'/>
  <cfdi:Complemento><tfd:TimbreFiscalDigital xmlns:tfd='http://www.sat.gob.mx/TimbreFiscalDigital' UUID='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'/></cfdi:Complemento>
</cfdi:Comprobante>`;
    const parsed = parseCfdi(xml);
    expect(parsed.uuid).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(parsed.emisor.rfc).toBe("ACM010101AAA");
    expect(parsed.total).toBe(116);
  });
});
