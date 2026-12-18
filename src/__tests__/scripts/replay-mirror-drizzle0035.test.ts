// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readIsolatedDrizzleReplay } from "../../../scripts/ci/drizzle-history/control.mjs";
import { aplicarDrizzle0035, PATCH_0035 } from "../../../scripts/lib/replayMirrorDrizzle0035";
import { auditarIndiceReplayMirror, huellaDefinicion, indexarMigraciones } from "../../../scripts/lib/replayMirror";
import { extraerFunciones } from "../../../scripts/lib/replayMirrorFunctions";

const read = (file: string) => readFileSync(file, "utf8");
const sources = readIsolatedDrizzleReplay();
const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries;
const migrations = new Map(readdirSync("supabase/migrations").filter(file => file.endsWith(".sql"))
  .map(file => [file, read(`supabase/migrations/${file}`)]));
const historical = indexarMigraciones(migrations);
const mirrors = new Map(["crear_embarque_borrador_core", "sync_cotizacion_embarque_link"]
  .map(name => [`supabase/schema/embarques/${name}.sql`, read(`supabase/schema/embarques/${name}.sql`)]));

// 0198 sustituye una de las dos funciones. Conserva la huella del resultado de
// 0035 obtenida del volcado PostgreSQL de 0185 y compara el espejo final con 0198.
function conAlmacenaje(index: typeof historical) {
  const file = "0198_almacenaje_conversion_embarque_ubicacion.sql";
  const reemplazos = indexarMigraciones(new Map([[file, sources.get(file)!]]));
  expect([...reemplazos.keys()]).toEqual(["crear_embarque_borrador_core(uuid)"]);
  return new Map([...index, ...reemplazos]);
}

describe("bounded Drizzle0035 dynamic replay model", () => {
  it("derives both mirrors from immutable preimages without changing the input index", () => {
    const result = aplicarDrizzle0035(historical, sources, journal);
    expect(huellaDefinicion(result.get("crear_embarque_borrador_core(uuid)")!.definicion))
      .toBe("79cbe99c7a1f62c4fdb5a7d1ec45c00b00d7e261089684d00a9b17f2e3b740e0");
    expect(auditarIndiceReplayMirror(mirrors, conAlmacenaje(result), []).violaciones).toEqual([]);
    expect(historical.get("crear_embarque_borrador_core(uuid)")!.migracion).toBe("20261012224500_fix_conversion_puertos_uuid.sql");
    expect(result.size).toBe(historical.size);
    const targets = new Set(["crear_embarque_borrador_core(uuid)", "sync_cotizacion_embarque_link()"]);
    for (const [signature, definition] of historical) {
      if (!targets.has(signature)) expect(result.get(signature)).toBe(definition);
    }
  });

  it("matches both definitions in the independently regenerated PostgreSQL baseline", () => {
    const dump = extraerFunciones(read("supabase/schema/baseline.sql").replaceAll("CREATE FUNCTION public.", "CREATE OR REPLACE FUNCTION public."));
    const result = conAlmacenaje(aplicarDrizzle0035(historical, sources, journal));
    for (const signature of ["crear_embarque_borrador_core(uuid)", "sync_cotizacion_embarque_link()"]) {
      expect(dump.find(definition => definition.firma === signature)?.cuerpo).toBe(result.get(signature)!.definicion.cuerpo);
    }
  });

  it.each(["missing", "tampered"])("rejects %s source", mode => {
    const changed = new Map(sources);
    if (mode === "missing") changed.delete(PATCH_0035);
    else changed.set(PATCH_0035, sources.get(PATCH_0035)! + "\n-- drift");
    expect(() => aplicarDrizzle0035(historical, changed, journal)).toThrow(/patch source/);
  });

  it.each(["crear_embarque_borrador_core(uuid)", "sync_cotizacion_embarque_link()"])("rejects altered preimage and later definition for %s", signature => {
    const changed = new Map(historical);
    const previous = historical.get(signature)!;
    changed.set(signature, { ...previous, definicion: { ...previous.definicion, cuerpo: previous.definicion.cuerpo + " " } });
    expect(() => aplicarDrizzle0035(changed, sources, journal)).toThrow(/preimage/);
    changed.set(signature, { ...previous, migracion: "20990101000000_new_definition.sql" });
    expect(() => aplicarDrizzle0035(changed, sources, journal)).toThrow(/preimage/);
    changed.delete(signature);
    expect(() => aplicarDrizzle0035(changed, sources, journal)).toThrow(/preimage/);
  });

  it("rejects unsupported journal order, timestamps, additions and source order", () => {
    for (const changed of [journal.slice(0, 40), [...journal, { idx: 50, tag: "0050_new", when: journal[49].when + 1 }],
      journal.map((entry: object, idx: number) => idx === 39 ? { ...entry, when: journal[38].when } : entry),
      journal.map((entry: object, idx: number) => idx === 39 ? { ...entry, tag: "0039_other" } : entry),
      journal.map((entry: object, idx: number) => idx === 38 ? { ...entry, when: journal[37].when } : entry),
      journal.map((entry: object, idx: number) => idx === 38 ? { ...entry, tag: "0038_other" } : entry),
      journal.map((entry: object, idx: number) => idx === 37 ? { ...entry, when: journal[36].when } : entry),
      journal.map((entry: object, idx: number) => idx === 37 ? { ...entry, tag: "0037_other" } : entry),
      journal.map((entry: object, idx: number) => idx === 36 ? { ...entry, when: journal[35].when } : entry),
      journal.map((entry: object, idx: number) => idx === 35 ? { ...entry, tag: "0035_other" } : entry)]) {
      expect(() => aplicarDrizzle0035(historical, sources, changed)).toThrow(/order/);
    }
    expect(() => aplicarDrizzle0035(historical, new Map([...sources].reverse()), journal)).toThrow(/order/);
  });

  it.each(["0037_cotizacion_especial_trigger_permissions.sql", "0038_coordinador_fijo_por_cliente.sql", "0039_cotizacion_margen_moneda_homogenea.sql", "0040_coordinador_permission_boundary.sql", "0041_prospecto_housekeeping_historicos.sql", "0042_periodo_cerrado_campos_derivados.sql", "0048_limpieza_indices_duplicados.sql"])("rejects unreviewed later source %s even when the earlier patch is intact", key => {
    const changed = new Map(sources);
    changed.set(key, sources.get(key)! + "\nCREATE OR REPLACE FUNCTION public.sync_cotizacion_embarque_link() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;");
    expect(() => aplicarDrizzle0035(historical, changed, journal)).toThrow(/later source/);
  });

  it("still rejects altered output instead of accepting a matching exception", () => {
    const changed = new Map([...mirrors].map(([file, sql]) => [file, sql.replace("RETURN NEW;", "RETURN NULL;").replace("RETURN v_embarque_id;", "RETURN NULL;")]));
    expect(auditarIndiceReplayMirror(changed, conAlmacenaje(aplicarDrizzle0035(historical, sources, journal)), []).violaciones).toHaveLength(2);
  });

  it.each([
    "0057_pricing_vinculo_huella_rls_initplan.sql",
    "0058_pricing_faltantes_texto.sql",
    "0059_broker_rol.sql",
    "0060_brokers_fase1.sql",
    "0061_broker_fuente_lead.sql",
    "0062_brokers_fase2.sql",
    "0063_brokers_fase2_lecturas.sql",
    "0064_brokers_fase3_comisiones.sql",
    "0065_brokers_tenant_scope.sql",
    "0066_facturas_filtros_globales.sql",
    "0067_broker_trigger_acl.sql",
    "0068_perfil_fiscal_emisor.sql",
    "0069_isr_resico_contrato.sql",
    "0070_factura_resico_totales_agrupados.sql",
    "0071_isr_resico_cotizacion_embarque.sql",
    "0095_pricing_sla_horas_habiles.sql",
    "0096_pricing_submodalidad_incoterms_modo.sql",
    "0097_pricing_plazos_por_modo.sql",
    "0098_pricing_lcl_imo_modalidad_negocio.sql",
    "0099_recargos_base_por_unidad_o_embarque.sql",
    "0100_tarifario_aereo_terrestre_base.sql",
    "0101_tarifa_multimodo_moneda.sql",
    "0102_pricing_banderas_aereas.sql",
    "0103_cotizacion_banderas_aereas.sql",
    "0104_costeo_tarifa_tramos_tenant_scope.sql",
    "0105_tarifa_aerea_escalas_reorden.sql",
    "0106_recargo_minimo_proveedor.sql",
    "0107_pricing_solicitud_terrestre.sql",
    "0108_pricing_fase5_operacion.sql",
    "0109_pricing_modos_tenant_scope.sql",
    "0110_pricing_msds_pdf_obligatoria.sql",
    "0111_pricing_fase6_recotizar_costo_real.sql",
    "0112_pricing_recotizar_vigencia_columnas.sql",
    "0113_pricing_motivo_perdida.sql",
    "0114_recargos_local_internacional.sql",
    "0115_correcciones_auditoria_negocio.sql",
    "0124_crm_vincular_adopta_moneda_oportunidad_vacia.sql",
    "0125_conciliar_movimiento_pago_auth_error.sql",
    "0126_conciliar_movimiento_pago_auth_error.sql",
    "0198_almacenaje_conversion_embarque_ubicacion.sql",
  ])("rejects a changed newly reviewed source %s", key => {
    const changed = new Map(sources);
    changed.set(key, sources.get(key)! + "\n-- altered bytes");
    expect(() => aplicarDrizzle0035(historical, changed, journal)).toThrow(/later source/);
  });

  it("requires the missing canonical terminator rather than weakening the parser", () => {
    const sql = mirrors.get("supabase/schema/embarques/sync_cotizacion_embarque_link.sql")!;
    expect(extraerFunciones(sql)).toHaveLength(1);
    expect(() => extraerFunciones(sql.replace(/\$function\$;\s*$/, "$function$"))).toThrow(/sin terminador/);
  });
});
