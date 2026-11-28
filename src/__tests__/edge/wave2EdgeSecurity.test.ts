import { describe, expect, it } from "vitest";
import {
  esFalloCancelacionIncierto,
  esRechazoDefinitivoPreTimbrado,
} from "../../../supabase/functions/_shared/facturapiErrorClasificacion.ts";
import {
  decodeXmlEntities,
  parseCfdi,
} from "../../../supabase/functions/_shared/cfdiParser.ts";
import { buildCors } from "../../../supabase/functions/_shared/cors.ts";
import { isAuthorized } from "../../../supabase/functions/preview-transactional-email/helpers.ts";

const SAMPLE_CFDI = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante Version="4.0" Fecha="2026-03-14T10:22:01" Moneda="MXN" SubTotal="1000" Total="1160" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="AAA010101AAA" Nombre="Proveedor &gt; Demo" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="BBB010101BBB" Nombre="Cliente"/>
  <cfdi:Conceptos>
    <cfdi:Concepto Descripcion="Servicio &quot;A &gt; B&quot;" Cantidad="1" ClaveUnidad="E48" ValorUnitario="1000" Importe="1000" ObjetoImp="02">
      <cfdi:Impuestos><cfdi:Traslados>
        <cfdi:Traslado Base="1000" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="160"/>
      </cfdi:Traslados></cfdi:Impuestos>
    </cfdi:Concepto>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="160">
    <cfdi:Traslados><cfdi:Traslado Base="1000" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="160"/></cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital UUID="11111111-2222-3333-4444-555555555555"/></cfdi:Complemento>
</cfdi:Comprobante>`;

describe("facturapiErrorClasificacion", () => {
  it("marca rechazos pre-timbrado definitivos cuando no hay idempotency en uso", () => {
    for (const status of [400, 401, 403, 422, 429]) {
      expect(esRechazoDefinitivoPreTimbrado(status, { status })).toBe(true);
    }
    expect(
      esRechazoDefinitivoPreTimbrado(409, { status: 409, code: "idempotency_key_in_use" }),
    ).toBe(false);
  });

  it("conserva claim ante errores 5xx, 408 o fallo de red", () => {
    for (const status of [0, 408, 500, 502, 503, 504]) {
      expect(esRechazoDefinitivoPreTimbrado(status, { status })).toBe(false);
      expect(esFalloCancelacionIncierto(status)).toBe(true);
    }
    expect(esFalloCancelacionIncierto(422)).toBe(false);
  });
});

describe("cfdiParser endurecido", () => {
  it("ignora comentarios, CDATA y bloques Addenda antes de extraer nodos", () => {
    const wrapped = SAMPLE_CFDI.replace(
      "</cfdi:Comprobante>",
      `<!-- <cfdi:Concepto Descripcion="Falso" Importe="999999"/> -->
       <![CDATA[<cfdi:TimbreFiscalDigital UUID="00000000-0000-0000-0000-000000000000"/>]]>
       <cfdi:Addenda><OtroNodo Total="999999"><cfdi:Traslado Impuesto="002" Importe="999"/></OtroNodo></cfdi:Addenda>
       </cfdi:Comprobante>`,
    );
    const parsed = parseCfdi(wrapped);
    expect(parsed.uuid).toBe("11111111-2222-3333-4444-555555555555");
    expect(parsed.total).toBe(1160);
    expect(parsed.conceptos).toHaveLength(1);
    expect(parsed.iva_trasladado).toBe(160);
  });

  it("maneja '>' literal dentro de atributos y rechaza nodos raíz duplicados", () => {
    const withGtAttr = SAMPLE_CFDI.replace('Nombre="Proveedor &gt; Demo"', 'Nombre="Proveedor > Demo"');
    expect(parseCfdi(withGtAttr).emisor.nombre).toBe("Proveedor > Demo");

    const dupComprobante = `${SAMPLE_CFDI}\n<cfdi:Comprobante Version="4.0"/>`;
    expect(() => parseCfdi(dupComprobante)).toThrow(/múltiples Comprobante/);

    const dupTfd = SAMPLE_CFDI.replace(
      "</cfdi:Complemento>",
      `<tfd:TimbreFiscalDigital UUID="99999999-9999-9999-9999-999999999999"/></cfdi:Complemento>`,
    );
    expect(() => parseCfdi(dupTfd)).toThrow(/múltiples TimbreFiscalDigital/);
  });

  it("no falla con code points fuera de rango o surrogates", () => {
    expect(decodeXmlEntities("OK &#x1F600; &#xD800; &#99999999;")).toBe("OK 😀 &#xD800; &#99999999;");
  });
});

describe("cors whitelist Lovable Cloud", () => {
  const reqOrigin = (origin: string) => new Request("https://x.test", { headers: { origin } });

  it("acepta preview oficial de LibreCarga y rechaza subdominios .lovable.app arbitarios", () => {
    const preview = "https://id-preview--341dfc00-0308-4aba-9246-e4b2041e31f1.lovable.app";
    expect(buildCors(reqOrigin(preview))["Access-Control-Allow-Origin"]).toBe(preview);
    expect(buildCors(reqOrigin("https://evil-tenant.lovable.app"))["Access-Control-Allow-Origin"]).toBe("null");
    expect(buildCors(reqOrigin("https://otro.lovableproject.com"))["Access-Control-Allow-Origin"]).toBe("null");
  });
});

describe("preview-transactional-email isAuthorized", () => {
  it("exige prefijo Bearer explícito", () => {
    expect(isAuthorized("Bearer mi-secreto", "mi-secreto")).toBe(true);
    expect(isAuthorized("bearer mi-secreto", "mi-secreto")).toBe(true);
    expect(isAuthorized("mi-secreto", "mi-secreto")).toBe(false);
    expect(isAuthorized("Basic mi-secreto", "mi-secreto")).toBe(false);
  });
});
