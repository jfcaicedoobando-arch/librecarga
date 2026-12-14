import { describe, expect, it } from "vitest";
import { auditObject } from "../audit-rpc-columns";

const catalog = new Map([
  ["cotizaciones", new Set(["id", "tarifa_id", "organization_id"])],
  ["conceptos_costo", new Set(["id", "embarque_id"])],
  ["embarques", new Set(["id", "expediente", "cerrado_at", "puerto_id"])],
  ["proveedor_facturas", new Set(["id", "proveedor_id", "folio_proveedor"])],
  ["proveedores", new Set(["id", "nombre"])],
]);

const missing = (body: string, kind: "function" | "view" = "function") =>
  auditObject({ name: "fixture", kind, body }, catalog).map(f => f.alias + "." + f.column);

describe("audit:rpc-columns reconoce los alias que genera PostgreSQL", () => {
  it.each(["(", "( (", "((("])("valida la tabla al inicio de un JOIN con %s", open => {
    const sql = [
      "SELECT t.id::text, v.nombre FROM cotizaciones t JOIN proveedores v ON true",
      "UNION ALL SELECT t.folio_proveedor, v.nombre",
      "FROM " + open + "public.proveedor_facturas AS t LEFT JOIN proveedores v ON v.id = t.proveedor_id",
      ")".repeat(open.replaceAll(" ", "").length),
    ].join("\n");
    expect(missing(sql, "view")).toEqual([]);
    expect(missing(sql.replaceAll("t.folio_proveedor", "t.folio_erroneo"), "view")).toEqual(["t.folio_erroneo"]);
  });

  it("reconoce la tabla tras INTO con varios destinos aunque otra sentencia reutilice el alias", () => {
    const sql = [
      "SELECT c.tarifa_id, c.organization_id INTO v_tarifa, v_org FROM public.cotizaciones c;",
      "SELECT c.embarque_id FROM conceptos_costo c;",
    ].join("\n");
    expect(missing(sql)).toEqual([]);
    expect(missing(sql.replace("c.tarifa_id", "c.tarifa_inexistente"))).toEqual(["c.tarifa_inexistente"]);
  });

  it("una CTE simple no oculta errores de su proyección ni de la tabla con el mismo alias", () => {
    const sql = [
      "WITH emb AS MATERIALIZED (SELECT id, expediente, cerrado_at FROM public.embarques),",
      "costos AS (SELECT e.embarque_id FROM conceptos_costo e)",
      "SELECT e.expediente, e.cerrado_at INTO v_exp, v_fecha FROM emb e;",
    ].join("\n");
    expect(missing(sql)).toEqual([]);
    expect(missing(sql.replace("e.expediente", "e.puerto_id"))).toEqual(["e.puerto_id"]);
    expect(missing(sql.replace("e.embarque_id", "e.embarque_erroneo"))).toEqual(["e.embarque_erroneo"]);
    expect(missing(sql.replaceAll("cerrado_at", "cerrado_erroneo"))).toEqual(["e.cerrado_erroneo"]);
    expect(catalog.has("emb")).toBe(false);
  });

  it("no toma SELECT por el nombre de una tabla en una subconsulta", () => {
    const sql = "SELECT t.folio_erroneo FROM proveedor_facturas t JOIN (SELECT t FROM cotizaciones t) x ON true";
    expect(missing(sql, "view")).toEqual(["t.folio_erroneo"]);
  });
});
