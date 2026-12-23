import { describe, expect, it } from "vitest";
import { CotizacionDocument } from "@/pdf/documents/CotizacionDocument";
import { TarifarioDocument } from "@/pdf/documents/TarifarioDocument";
import { cotizacion, emisor } from "./fixtures";
import { inspectPdf } from "./inspectPdf";

describe("Idioma del PDF con renderer real", () => {
  it("exporta ambas versiones sin cambiar cantidades, monedas ni texto capturado", async () => {
    const c = { ...cotizacion, notas: "Condición capturada sin traducción automática." };
    const original = JSON.stringify(c);
    const es = await inspectPdf("cotizacion-idioma-es", <CotizacionDocument cotizacion={c} emisor={emisor} />);
    const en = await inspectPdf("cotizacion-idioma-en", <CotizacionDocument cotizacion={c} emisor={emisor} idioma="en" />);
    expect(es.text).toContain("Cotización");
    expect(en.text).toContain("Quotation");
    expect(en.text).toContain("Sales charges");
    expect(en.text).toContain("VAT type");
    expect(en.text).toContain("Out of scope");
    expect(en.text).toContain("Page 1 of");
    expect(en.text).not.toContain("Gestión comercial");
    for (const text of [c.cliente_nombre, c.descripcion_mercancia!, c.notas, "USD 1,800.00", "MXN 1,160.00"]) {
      expect(es.text).toContain(text);
      expect(en.text).toContain(text);
    }
    expect(JSON.stringify(c)).toBe(original);
    expect(en.pages).toBe(es.pages);
  });

  it("traduce el tarifario sin cambiar rutas, precios ni notas", async () => {
    const c = { ...cotizacion, tarifas_informativas: [{ id: "sintetica", modo: "Terrestre", modalidad_equipo: "Porta Contenedor", origen: "Manzanillo", destino: "Monterrey", unidad_medida: "Viaje", precio: 1500, moneda: "USD", notas: "Nota capturada" }] };
    const result = await inspectPdf("tarifario-idioma-en", <TarifarioDocument cotizacion={c} emisor={emisor} idioma="en" />);
    for (const text of ["Informative rate sheet", "Current rates", "Road", "Trip", "Manzanillo", "Monterrey", "USD 1,500.00", "Nota capturada"]) expect(result.text).toContain(text);
    expect(result.text).not.toContain("Tarifas vigentes");
  });
});