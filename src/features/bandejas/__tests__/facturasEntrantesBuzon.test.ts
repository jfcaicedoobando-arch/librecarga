/**
 * Reglas puras del Buzón de facturas de proveedor (v13.365.0).
 */
import { describe, it, expect } from "vitest";
import {
  DIAS_ATRASO_BUZON,
  antiguedadEntrante,
  coincideBusquedaEntrante,
  entranteSinImporte,
  importeEntrante,
  entranteSinXml,
  etiquetaAntiguedad,
  filtrarEntrantes,
  ordenarEntrantes,
  resumirBuzon,
  type FilaBuzon,
} from "@/features/bandejas/domain/facturasEntrantesBuzon";

const AHORA = new Date("2026-07-30T12:00:00.000Z");

function fila(over: Partial<FilaBuzon> = {}): FilaBuzon {
  return {
    nombre_archivo: "FA001.pdf",
    created_at: "2026-07-30T08:00:00.000Z",
    archivo_path: "org/emb/hash-FA001.pdf",
    xml_path: "org/emb/hash-FA001.xml",
    folio_serie: "A-1",
    embarques: { expediente: "ELEXP00250" },
    proveedores: { nombre: "Evergreen Shipping", origen_proveedor: "Nacional" },
    ...over,
  };
}

describe("etiquetaAntiguedad", () => {
  it("usa etiquetas humanas para hoy y ayer", () => {
    expect(etiquetaAntiguedad(0)).toEqual({ label: "Hoy", tono: "neutral" });
    expect(etiquetaAntiguedad(1)).toEqual({ label: "Ayer", tono: "info" });
  });

  it("escala el tono conforme se atrasa el documento", () => {
    expect(etiquetaAntiguedad(2).tono).toBe("info");
    expect(etiquetaAntiguedad(DIAS_ATRASO_BUZON).tono).toBe("warning");
    expect(etiquetaAntiguedad(6).tono).toBe("warning");
    expect(etiquetaAntiguedad(7).tono).toBe("destructive");
  });

  it("resuelve la antigüedad de una fila", () => {
    const res = antiguedadEntrante(fila({ created_at: "2026-07-25T08:00:00.000Z" }), AHORA);
    expect(res.dias).toBe(5);
    expect(res.tono).toBe("warning");
  });
});

describe("entranteSinXml", () => {
  it("marca al proveedor nacional que no entregó XML", () => {
    expect(entranteSinXml(fila({ xml_path: null }))).toBe(true);
  });

  it("no marca al proveedor extranjero (el PDF basta)", () => {
    const extranjero = fila({
      xml_path: null,
      proveedores: { nombre: "Maersk BV", origen_proveedor: "Extranjero" },
    });
    expect(entranteSinXml(extranjero)).toBe(false);
  });

  it("no marca cuando el XML sí está adjunto", () => {
    expect(entranteSinXml(fila())).toBe(false);
  });
});

describe("coincideBusquedaEntrante", () => {
  it("busca sin acentos ni mayúsculas en proveedor, expediente, folio y archivo", () => {
    const row = fila({ proveedores: { nombre: "Marítima Peña", origen_proveedor: "Nacional" } });
    expect(coincideBusquedaEntrante(row, "maritima")).toBe(true);
    expect(coincideBusquedaEntrante(row, "ELEXP002")).toBe(true);
    expect(coincideBusquedaEntrante(row, "a-1")).toBe(true);
    expect(coincideBusquedaEntrante(row, "fa001")).toBe(true);
    expect(coincideBusquedaEntrante(row, "hapag")).toBe(false);
  });

  it("acepta todo cuando el término está vacío", () => {
    expect(coincideBusquedaEntrante(fila(), "   ")).toBe(true);
  });

  // v13.619.0 — Operador del embarque: por correo y por nombre derivado.
  it("encuentra por el operador del embarque", () => {
    const row = fila({
      embarques: { expediente: "ELIMP00295", operador: "valeria.zamora@elogistix.com" },
    });
    expect(coincideBusquedaEntrante(row, "valeria")).toBe(true);
    expect(coincideBusquedaEntrante(row, "Valeria Zamora")).toBe(true);
    expect(coincideBusquedaEntrante(row, "zamora@elogistix")).toBe(true);
    expect(coincideBusquedaEntrante(row, "alan")).toBe(false);
  });
});

describe("filtrarEntrantes", () => {
  const viejo = fila({ created_at: "2026-07-20T08:00:00.000Z", nombre_archivo: "viejo.pdf" });
  const nuevo = fila({ created_at: "2026-07-30T08:00:00.000Z", nombre_archivo: "nuevo.pdf" });
  const sinXml = fila({ created_at: "2026-07-29T08:00:00.000Z", xml_path: null, nombre_archivo: "sinxml.pdf" });
  const conNota = fila({ created_at: "2026-07-28T08:00:00.000Z", nota: "Falta sello", nombre_archivo: "nota.pdf" });
  const todas = [nuevo, viejo, sinXml, conNota];

  it("ordena por antigüedad ascendente por defecto", () => {
    expect(filtrarEntrantes(todas, { ahora: AHORA }).map((r) => r.nombre_archivo)).toEqual([
      "viejo.pdf",
      "nota.pdf",
      "sinxml.pdf",
      "nuevo.pdf",
    ]);
  });

  it("aplica el chip de atrasados", () => {
    const res = filtrarEntrantes(todas, { chip: "atrasados", ahora: AHORA });
    expect(res.map((r) => r.nombre_archivo)).toEqual(["viejo.pdf"]);
  });

  it("aplica el chip de sin XML y el de nota", () => {
    expect(filtrarEntrantes(todas, { chip: "sin_xml", ahora: AHORA })).toHaveLength(1);
    expect(filtrarEntrantes(todas, { chip: "con_nota", ahora: AHORA })).toHaveLength(1);
  });

  it("combina búsqueda con chip", () => {
    const res = filtrarEntrantes(todas, { chip: "sin_xml", q: "nuevo", ahora: AHORA });
    expect(res).toHaveLength(0);
  });
});

describe("ordenarEntrantes", () => {
  it("respeta desfases, empates y la lista original en un buzón completo", () => {
    const filas = Array.from({ length: 200 }, (_, i) => ({
      nombre_archivo: "entrante-" + i,
      created_at: i === 199 ? "2026-11-30T23:59:59-06:00" : "2026-12-01T05:00:00Z",
    }));
    const original = filas.slice();
    const recientes = ordenarEntrantes(filas, "recientes");
    expect(recientes).toEqual([original[199], ...original.slice(0, -1)]);
    expect(ordenarEntrantes(recientes, "antiguos")).toEqual(original);
    expect(filas).toEqual(original);
  });
  it("ordena por proveedor alfabéticamente", () => {
    const a = fila({ proveedores: { nombre: "Zim", origen_proveedor: "Nacional" } });
    const b = fila({ proveedores: { nombre: "Alpha", origen_proveedor: "Nacional" } });
    expect(ordenarEntrantes([a, b], "proveedor")[0].proveedores?.nombre).toBe("Alpha");
  });

  it("ordena de más reciente a más antiguo", () => {
    const viejo = fila({ created_at: "2026-07-01T00:00:00.000Z", nombre_archivo: "v.pdf" });
    const nuevo = fila({ created_at: "2026-07-29T00:00:00.000Z", nombre_archivo: "n.pdf" });
    expect(ordenarEntrantes([viejo, nuevo], "recientes")[0].nombre_archivo).toBe("n.pdf");
  });
});

describe("resumirBuzon", () => {
  it("cuenta siempre sobre el total, no sobre lo filtrado", () => {
    const res = resumirBuzon(
      [
        fila({ created_at: "2026-07-20T00:00:00.000Z" }),
        fila({ xml_path: null }),
        fila(),
      ],
      AHORA,
    );
    expect(res).toEqual({ total: 3, atrasados: 1, sinXml: 1 });
  });
});

/** v13.398.0 — Importe detectado: marca y filtro. */
describe("entranteSinImporte", () => {
  it("marca los documentos sin total detectado", () => {
    expect(entranteSinImporte(fila({ total_detectado: null }))).toBe(true);
    expect(entranteSinImporte(fila())).toBe(true);
  });

  it("no marca los documentos con total positivo", () => {
    expect(entranteSinImporte(fila({ total_detectado: 1234.5 }))).toBe(false);
  });

  it("trata el total en cero como importe faltante", () => {
    expect(entranteSinImporte(fila({ total_detectado: 0 }))).toBe(true);
  });

  // v13.618.0 — Documentos sin XML: vale el monto que declaró operaciones.
  it("no marca los documentos con monto declarado por operaciones", () => {
    expect(
      entranteSinImporte(fila({ total_detectado: null, monto_declarado: 980 })),
    ).toBe(false);
  });
});

describe("importeEntrante", () => {
  it("prefiere el subtotal sin IVA del CFDI", () => {
    expect(
      importeEntrante(
        fila({ subtotal_detectado: 100, total_detectado: 116, moneda_detectada: "USD", monto_declarado: 90 }),
      ),
    ).toEqual({ monto: 100, moneda: "USD", fuente: "cfdi", conIva: false, totalConIva: 116 });
  });

  it("cae al total con IVA cuando el documento no tiene subtotal guardado", () => {
    expect(
      importeEntrante(fila({ total_detectado: 116, moneda_detectada: "USD", monto_declarado: 90 })),
    ).toEqual({ monto: 116, moneda: "USD", fuente: "cfdi", conIva: true, totalConIva: 116 });
  });

  it("usa el declarado cuando no hay CFDI", () => {
    expect(
      importeEntrante(fila({ monto_declarado: 90, moneda_declarada: "EUR" })),
    ).toEqual({ monto: 90, moneda: "EUR", fuente: "declarado", conIva: false, totalConIva: null });
  });


  it("regresa null cuando no hay ningún importe", () => {
    expect(importeEntrante(fila())).toBeNull();
  });
});

describe("chip sin_importe", () => {
  it("deja sólo los documentos sin importe detectado", () => {
    const filas = [
      fila({ nombre_archivo: "con.pdf", total_detectado: 500, moneda_detectada: "USD" }),
      fila({ nombre_archivo: "sin.pdf", total_detectado: null }),
    ];
    const resultado = filtrarEntrantes(filas, { chip: "sin_importe", ahora: AHORA });
    expect(resultado.map((r) => r.nombre_archivo)).toEqual(["sin.pdf"]);
  });
});
