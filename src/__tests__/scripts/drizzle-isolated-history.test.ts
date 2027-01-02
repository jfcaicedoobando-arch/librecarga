import { mkdtempSync, cpSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { HISTORY, listIsolatedHistory, readIsolatedDrizzleReplay } from "../../../scripts/ci/drizzle-history/control.mjs";
import { extraerFunciones } from "../../../scripts/lib/replayMirrorFunctions";
import { scanDrizzleReplay, type DrizzleReplayEntry } from "../../../scripts/lib/audit-drizzle-replay";

const roots: string[] = [];
const read = (file: string) => readFileSync(file, "utf8");
function createFixture() {
  const root = mkdtempSync(join(tmpdir(), "drizzle-isolated-"));
  for (const dir of ["scripts/ci/drizzle-history", "drizzle/migrations", "supabase/migrations"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  cpSync("scripts/ci/drizzle-history", join(root, "scripts/ci/drizzle-history"), { recursive: true });
  cpSync("drizzle/replay.json", join(root, "drizzle/replay.json"));
  for (const item of HISTORY.filter(item => item.eligibleName)) {
    cpSync(`drizzle/migrations/${item.file}`, join(root, "drizzle/migrations", item.file));
  }
  return root;
}
function fixture() {
  const root = createFixture();
  roots.push(root);
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("isolated Drizzle history is not deployment-eligible", () => {
  it("preserva en 0147 la misma función de pago de 0138 salvo el salto de línea final", () => {
    const original = read("drizzle/migrations/0138_pago_programado_reintento.sql");
    const repetida = read("drizzle/migrations/0147_0138_pago_programado_reintento.sql");
    expect(repetida + "\n").toBe(original);
  });

  it("conserva el crédito de 0156 y encadena el puente después de la migración oficial", () => {
    const { entries } = JSON.parse(read("drizzle/migrations/meta/_journal.json"));
    expect(entries[156]).toMatchObject({ idx: 156, when: 1797261289507, tag: "0156_credito_saldo_redondeo_centavos" });
    const snapshot = (idx: number) => JSON.parse(read("drizzle/migrations/meta/" + String(idx).padStart(4, "0") + "_snapshot.json"));
    expect(snapshot(156).id).toBe("c79cc4f9-77d4-4067-9e74-4d479d331418");
    expect(entries[178].tag).toBe("0178_duplicar_cotizacion_folio_prospecto");
    for (let idx = 156; idx < entries.length; idx++) {
      expect(entries[idx].idx).toBe(idx);
      expect(entries[idx].when).toBeGreaterThan(entries[idx - 1].when);
      expect(snapshot(idx).prevId).toBe(snapshot(idx - 1).id);
      if (idx > 156 && idx <= 177) expect(entries[idx].tag).toMatch(new RegExp("^0" + idx + "_librepaq_"));
    }
  });

  it("requires the pinned preimages and rejects a copy in deployable migrations", () => {
    const root = fixture();
    const preimages = join(root, "scripts/ci/drizzle-history/preconditions/authority-0092-0094.sql");
    const misplaced = join(root, "supabase/migrations/20990101000000_authority_preimages.sql");
    cpSync(preimages, misplaced);
    expect(() => listIsolatedHistory(root)).toThrow(/must not be deployment-eligible/);
    rmSync(misplaced);
    writeFileSync(preimages, read(preimages) + "\n-- changed preimages");
    expect(() => listIsolatedHistory(root)).toThrow(/Isolated history hash mismatch/);
  });

  it("pins recovered history without replaying it or accepting copies in active migrations", () => {
    const root = fixture();
    const archive = "scripts/ci/drizzle-history/archive/2026-11-23/0105_pricing_complejidad_baja_tarifa_vigente.sql";
    expect(listIsolatedHistory(root)).not.toContain(archive);
    const misplaced = join(root, "drizzle/migrations/0115_archived.sql");
    cpSync(join(root, archive), misplaced);
    expect(() => listIsolatedHistory(root)).toThrow(/must not be deployment-eligible/);
    rmSync(misplaced);
    writeFileSync(join(root, archive), read(join(root, archive)) + "\n-- altered");
    expect(() => listIsolatedHistory(root)).toThrow(/Isolated history hash mismatch/);
  });

  it("verifies immutable order, archived collision provenance and the effective body", () => {
    const paths = listIsolatedHistory();
    expect(paths.map(path => path.split("/").at(-1))).toEqual([
      "0021_refacturar_proforma_rpc.sql", "0022_refacturar_proforma_abre_edicion.sql",
      "0022_cotizacion_comercial.sql", "0023_margen_minimo_utilidad_rpc.sql",
      "0026_comisiones_recalcular_al_asignar_vendedora.sql", "0027_clientes_tipo_cliente.sql",
      "0028_pricing_tipo_operacion_sector.sql", "0029_cotizacion_handover.sql",
      "0030_pricing_reglas_plazos.sql", "0031_cotizacion_autorizacion.sql",
      "0032_cliente_especial_sin_autorizacion.sql", "0033_handover_embarque_al_aceptar.sql",
      "0034_prospecto_solo_borrador.sql", "0035_cotizacion_aceptada_hasta_confirmar_embarque.sql", "0036_cotizacion_handover_tenant_scope.sql",
      "0037_cotizacion_especial_trigger_permissions.sql",
      "0038_coordinador_fijo_por_cliente.sql",
      "0039_cotizacion_margen_moneda_homogenea.sql",
      "0040_coordinador_permission_boundary.sql",
      "0041_prospecto_housekeeping_historicos.sql",
      "0042_periodo_cerrado_campos_derivados.sql",
      "0043_bitacora_no_falsificable.sql",
      "0044_efe_xml_hash_unico_vivo.sql",
      "0045_provision_owner_sin_membresia.sql",
      "0046_cerrar_funciones_internas_abiertas.sql",
      "0047_rls_auth_uid_initplan_backport.sql",
      "0048_limpieza_indices_duplicados.sql",
      "0049_liquidaciones_lectura_finanzas_gerentes.sql",
      "0050_registrar_evento_tracking_embarque.sql",
      "0051_procesamiento_facturapi_webhook.sql",
      "0052_envios_proforma_recuperables.sql",
      "0053_provision_membresia_atomica.sql",
      "0054_conteos_sidebar.sql",
      "0055_embarques_paginacion_filtros.sql",
      "0056_facturacion_bandejas_ligeras.sql",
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
      "0072_isr_resico_revision_embarque.sql",
      "0073_isr_resico_proforma_normal.sql",
      "0074_isr_resico_consolidacion_proformas.sql",
      "0075_isr_resico_conversion_proforma.sql",
      "0076_isr_resico_factura_manual.sql",
      "0077_isr_resico_intentos_timbrado.sql",
      "0078_isr_resico_recuperar_timbrado.sql",
      "0079_isr_resico_cobranza.sql",
      "0080_isr_resico_timbrado_notas.sql",
      "0081_isr_resico_timbrado_rep.sql",
      "0082_isr_resico_reemplazo.sql",
      "0083_selected_security_internal_helpers_snapshot_writes.sql",
      "0084_brokers_tabulador_comisiones.sql",
      "0085_broker_alta_prospecto_propiedades_empresa.sql",
      "0086_empresa_prospecto_externo.sql",
      "0087_oportunidad_vendedor_externo.sql",
      "0088_oportunidad_vendedor_externo_guard_null.sql",
      "0089_brokers_comision_exclusiva_sin_kam.sql",
      "0090_lectores_membresias_y_libro_respetan_rls.sql",
      "0091_demoras_y_pago_detalle_acceso_protegido.sql",
      "authority-0092-0094.sql",
      "0092_auxiliares_seleccionados_acceso_protegido.sql",
      "0093_actividad_embarque_bitacora_misma_organizacion.sql",
      "0094_autoridad_local_avisos_seleccionados.sql",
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
      "0107_pricing_tarifa_vigente_acl.sql",
      "0108_pricing_fase5_operacion.sql",
      "0109_pricing_modos_tenant_scope.sql",
      "0110_pricing_msds_pdf_obligatoria.sql",
      "0111_pricing_fase6_recotizar_costo_real.sql",
      "0112_pricing_recotizar_vigencia_columnas.sql",
      "0113_pricing_motivo_perdida.sql",
      "0114_recargos_local_internacional.sql",
      "0115_correcciones_auditoria_negocio.sql",
      "0116_pricing_vinculo_repin_politicas.sql",
      "0117_ct071_omitir_egreso_conciliado.sql",
      "0118_ct071_confirmacion_tesorero.sql",
      "0119_cxp_alcance_aprobacion_edicion.sql",
      "0120_co068_fecha_efectiva_entrega.sql",
      "0121_or041_cartera_cxc_al_corte.sql",
      "0122_arquitectura_captura_conciliacion_portal.sql",
      "0123_correcciones_auditoria_integral.sql",
      "0124_crm_vincular_adopta_moneda_oportunidad_vacia.sql",
      "0125_conciliar_movimiento_pago_auth_error.sql",
      "0126_conciliar_movimiento_pago_auth_error.sql",
      "0127_cxp_pago_bloqueo_sobregiro.sql",
      "0128_tarifa_cxp_reconciliacion.sql",
      "0129_demoras_autorizacion_admin.sql",
      "0130_security_hardening_dic2026.sql",
      "0131_pago_proveedor_tc_finito.sql",
      "0132_broker_helpers_service_role_only.sql",
      "0133_close_exposed_secdef_rpcs.sql",
      "0134_close_remaining_secdef_rpcs.sql",
      "0135_pnl_y_demoras_consistencia.sql",
      "0136_money_audit_rbac_y_consistencia.sql",
      "0137_fix_0136_sql_guards.sql",
      "0138_pago_programado_reintento.sql",
      "0139_pricing_disponibilidad_vinculo_cliente.sql",
      "0140_cotizacion_prospecto_origen_pricing.sql",
      "0141_demora_decision_revisada.sql",
      "0142_demoras_preservar_decisiones.sql",
      "0143_handover_reasignacion_revisada.sql",
      "0144_saldo_cartera_cliente.sql",
      "0145_umbrales_reconciliacion_atomicos.sql",
      "0146_pago_programado_moneda_revisada.sql",
      "0147_0138_pago_programado_reintento.sql",
      "0148_cotizacion_tarifa_futura_handover_programado.sql",
      "0149_reevaluar_abonos_y_pagos_programados.sql",
      "0150_broker_paginacion_y_totales.sql",
      "0151_pricing_fcl_y_peso_validado.sql",
      "0152_comprobacion_journal.sql",
      "0153_correcciones_auditoria_116.sql",
      "0154_proveedor_agente_y_reglas_auditoria.sql",
      "0155_correcciones_auditoria_38.sql",
      "0156_credito_saldo_redondeo_centavos.sql",
      "0157_librepaq_integracion.sql",
      "0158_librepaq_fuentes.sql",
      "0159_librepaq_pdf_extranjero.sql",
      "0160_librepaq_redondeo_documento.sql",
      "0161_librepaq_baja_fiscal.sql",
      "0162_librepaq_apertura.sql",
      "0163_librepaq_parciales.sql",
      "0164_librepaq_rep_lote.sql",
      "0165_librepaq_ajustes_y_reproceso.sql",
      "0166_librepaq_terceros.sql",
      "0167_librepaq_valuacion_pagos.sql",
      "0168_librepaq_fechas.sql",
      "0169_librepaq_liquidaciones.sql",
      "0170_librepaq_origen_fechas_y_divisas.sql",
      "0171_librepaq_centavo_anticipo.sql",
      "0172_librepaq_integridad_contable.sql",
      "0173_librepaq_recuperacion.sql",
      "0174_librepaq_bancos_sin_saldo.sql",
      "0175_librepaq_relectura.sql",
      "0176_librepaq_administracion.sql",
      "0177_librepaq_pendientes_cierre.sql",
      "0178_duplicar_cotizacion_folio_prospecto.sql",
      "0179_cotizacion_tc_embarque.sql",
      "0180_librepaq_ampliar_corte.sql",
      "0181_librepaq_semilla_idempotente.sql",
      "0182_auditoria_cxc.sql",
      "0183_auditoria_operaciones.sql",
      "0184_auditoria_comercial.sql",
      "0185_auditoria_tesoreria.sql",
      "0186_almacenaje_modo_operacion.sql",
      "0187_almacenaje_pricing_y_servicios.sql",
      "0188_almacenaje_operacion_y_portal.sql",
      "0189_almacenaje_crear_tarifa.sql",
      "0190_almacenaje_validar_solicitud_pricing.sql",
      "0191_almacenaje_responder_pricing.sql",
      "0192_almacenaje_calculo_y_cierre.sql",
      "0193_almacenaje_lectura_portal.sql",
      "0194_almacenaje_movimientos_y_salidas.sql",
      "0195_almacenaje_vincular_agente_proveedor.sql",
      "0196_almacenaje_agente_obligatorio.sql",
      "0197_almacenaje_confirmacion_conceptos_iva.sql",
      "0198_almacenaje_conversion_embarque_ubicacion.sql",
      "0199_almacenaje_tenant_scope.sql",
      "0200_almacenaje_cargos_y_conciliacion.sql",
      "0201_comprobacion_aplicacion_0200.sql",
      "0202_auditoria_almacenaje_y_demoras.sql",
      "0203_comprobacion_aplicacion_0202.sql",
      "0204_auditoria_r2_seguridad_y_operacion.sql",
      "0205_comprobacion_aplicacion_0204.sql",
      "0206_auditoria_r3_seguridad_rls_y_operacion.sql",
      "0207_comprobacion_aplicacion_0206.sql",
      "0208_librepaq_historicos_por_mes.sql",
      "0209_librepaq_paridad_de_tesoreria.sql",
      "0210_librepaq_soporte_devengos.sql",
      "0211_librepaq_diagnostico_origen.sql",
      "0212_librepaq_excepciones.sql",
      "0213_librepaq_cierre_mensual.sql",
      "0214_sustitucion_cfdi_proforma.sql",
      "0215_sustitucion_cobros_proforma.sql",
      "0216_comprobacion_aplicacion_0208_0215.sql",
      "0217_evidencia_bancaria.sql",
      "0218_comprobacion_aplicacion_0217.sql",
      "0219_estados_pdf.sql",
      "0220_mcp_solicitudes.sql",
      "0221_conciliacion_operativa.sql",
      "0222_invoice_cobertura.sql",
      "0223_terminacion_servicio.sql",
      "0224_alerta_pausa_bancaria.sql",
      "0225_librepaq_pulso.sql",
      "0226_comprobacion_aplicacion_0219_0225.sql",
      "0227_cortes_bancarios.sql",
      "0228_cuenta_de_cobro.sql",
      "0229_correccion_pago_proveedor.sql",
      "0230_comprobacion_aplicacion_0227_0229.sql",
      "0231_cotejo_pdf_servidor.sql",
      "0232_comprobacion_aplicacion_0231.sql",
      "0233_mcp_consulta_bancaria.sql",
      "0234_mcp_oauth.sql",
      "0235_fecha_liquidacion_bancaria.sql",
      "0236_mcp_vinculos_bancarios.sql",
      "0237_comprobacion_aplicacion_0233_0236.sql",
      "0238_mcp_accesos_semanales.sql",
      "0239_comprobacion_aplicacion_0238.sql",
      "0240_banco_vinculos_pdf_movimiento.sql",
      "0241_comprobacion_aplicacion_0240.sql",
      "0242_mcp_expediente.sql",
      "0243_comprobacion_aplicacion_0242.sql",
      "0244_sustitucion_rep.sql",
      "0245_comprobacion_aplicacion_0244.sql",
      "0246_mcp_sustitucion_rep.sql",
      "0247_comprobacion_aplicacion_0246.sql",
      "0248_revision_lote_cobros.sql",
      "0249_comprobacion_aplicacion_0248.sql",
      "0250_cobros_agrupados.sql",
      "0251_comprobacion_aplicacion_0250.sql",
      "0252_rep_fiscal.sql",
      "0253_comprobacion_aplicacion_0252.sql",
      "0254_mcp_documentos_rep.sql",
      "0255_comprobacion_aplicacion_0254.sql",
      "0256_mcp_consulta_erp.sql",
      "0257_comprobacion_aplicacion_0256.sql",
      "0258_conciliacion_repartos.sql",
      "0259_comprobacion_aplicacion_0258.sql",
      "0260_cxp_remesas.sql",
      "0261_comprobacion_aplicacion_0260.sql",
      "0262_publicacion_dof_usd.sql",
      "0263_comprobacion_aplicacion_0262.sql",
      "0264_pago_proveedor_fecha_libre.sql",
      "0265_pago_proveedor_fecha_libre_2.sql",
      "0266_traspasos_historicos.sql",
      "0267_mcp_traspasos_historicos.sql",
      "0268_comprobacion_aplicacion_0267.sql",
      "0269_mcp_revision_individual.sql",
      "0270_comprobacion_aplicacion_0269.sql",
      "0271_permiso_mcp_rep.sql",
      "0272_comprobacion_aplicacion_0271.sql",
      "0273_consolidacion_embarques.sql",
      "0274_comprobacion_aplicacion_0273.sql",
      "0275_ag19_facturas.sql",
      "0276_ag19_depositos.sql",
      "0277_comprobacion_aplicacion_0276.sql",
      "0278_librepaq_paridad_rep.sql",
      "0279_mcp_paridad_cobro.sql",
      "0280_comprobacion_aplicacion_0279.sql",
      "0281_librepaq_cron_vault.sql",
      "0282_comprobacion_aplicacion_0281.sql",
      "0283_librepaq_cadencia.sql",
      "0284_comprobacion_aplicacion_0283.sql",
      "0285_mcp_lecturas.sql",
      "0286_mcp_excepciones.sql",
      "0287_mcp_finanzas.sql",
      "0288_mcp_operaciones.sql",
      "0289_comprobacion_aplicacion_0285_0288.sql",
      "0290_librepaq_tandas.sql",
      "0291_comprobacion_aplicacion_0290.sql",
      "0292_carta_encomienda_agentes_aduanales.sql",
      "0293_comisiones_aprobacion_previa.sql",
      "0294_cierre_fcl_alertas.sql",
      "0295_mcp_operaciones_embarque.sql",
      "0296_mcp_anticipo_proveedor.sql",
      "0297_comprobacion_aplicacion_0296.sql",
      "0298_extracto_rep_dos_dias.sql",
      "0299_comprobacion_aplicacion_0298.sql",
      "0300_ag18_liberar_cotizacion_historica.sql",
      "0301_comprobacion_aplicacion_0300.sql",
      "0302_rep_agrupado.sql",
      "0303_comprobacion_aplicacion_0302.sql",
      "0304_cierre_rep_historico.sql",
      "0305_comprobacion_aplicacion_0304.sql",
      "0306_vinculos_nc_historicos.sql",
      "0307_comprobacion_aplicacion_0306.sql",
      "0308_auxiliar_rep_agrupado.sql",
      "0309_comprobacion_aplicacion_0308.sql",
      "0310_mcp_compras_nacionales.sql",
      "0311_comprobacion_aplicacion_0310.sql",
      "0312_cierre_mensual_indexado.sql",
      "0313_comprobacion_aplicacion_0312.sql",
      "0314_consolidacion_documental_embarques.sql",
      "0315_comprobacion_aplicacion_0314.sql",
      "0316_reintegros_conciliados.sql",
      "0317_comprobacion_aplicacion_0316.sql",
      "0318_auditoria_embarques_mcp.sql",
      "0319_mcp_documentos_embarques.sql",
      "0320_mcp_auditoria_financiera_embarque.sql",
      "0321_catalogo_auditoria_embarques.sql",
      "0322_consolidacion_complementaria.sql",
      "0323_estimacion_complementaria_reportes.sql",
      "0324_mcp_previsualizacion_complementaria.sql",
      "0325_atribucion_costos_conciliacion.sql",
      "0326_comprobacion_aplicacion_0318_0325.sql",
      "0327_cierre_mensual_por_lote.sql",
      "0328_comprobacion_aplicacion_0327.sql",
      "0329_conciliacion_bancaria_extracto.sql",
      "0330_comprobacion_aplicacion_0329.sql",
      "0331_mcp_alertas_y_lote.sql",
      "0332_mcp_cuota_retry_after.sql",
      "0333_comprobacion_aplicacion_0331_0332.sql",
    ]);
    expect(readIsolatedDrizzleReplay().size).toBe(311);
    expect(read("drizzle/migrations/0201_comprobacion_aplicacion_0200.sql").trim()).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0203_comprobacion_aplicacion_0202.sql").trim()).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0205_comprobacion_aplicacion_0204.sql").trim()).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0207_comprobacion_aplicacion_0206.sql").trim()).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0216_comprobacion_aplicacion_0208_0215.sql").trim()).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0218_comprobacion_aplicacion_0217.sql").trim()).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0226_comprobacion_aplicacion_0219_0225.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0230_comprobacion_aplicacion_0227_0229.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0232_comprobacion_aplicacion_0231.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0239_comprobacion_aplicacion_0238.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0241_comprobacion_aplicacion_0240.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0243_comprobacion_aplicacion_0242.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0245_comprobacion_aplicacion_0244.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0247_comprobacion_aplicacion_0246.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0249_comprobacion_aplicacion_0248.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0251_comprobacion_aplicacion_0250.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0253_comprobacion_aplicacion_0252.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0255_comprobacion_aplicacion_0254.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0257_comprobacion_aplicacion_0256.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0259_comprobacion_aplicacion_0258.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0261_comprobacion_aplicacion_0260.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0263_comprobacion_aplicacion_0262.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0268_comprobacion_aplicacion_0267.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0270_comprobacion_aplicacion_0269.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0272_comprobacion_aplicacion_0271.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0274_comprobacion_aplicacion_0273.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0277_comprobacion_aplicacion_0276.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0280_comprobacion_aplicacion_0279.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0282_comprobacion_aplicacion_0281.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0284_comprobacion_aplicacion_0283.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0289_comprobacion_aplicacion_0285_0288.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0291_comprobacion_aplicacion_0290.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0297_comprobacion_aplicacion_0296.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0299_comprobacion_aplicacion_0298.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0301_comprobacion_aplicacion_0300.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0303_comprobacion_aplicacion_0302.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0305_comprobacion_aplicacion_0304.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0307_comprobacion_aplicacion_0306.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0309_comprobacion_aplicacion_0308.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0311_comprobacion_aplicacion_0310.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0313_comprobacion_aplicacion_0312.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0315_comprobacion_aplicacion_0314.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0317_comprobacion_aplicacion_0316.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0326_comprobacion_aplicacion_0318_0325.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0328_comprobacion_aplicacion_0327.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0330_comprobacion_aplicacion_0329.sql")).toBe("SELECT 1;");
    expect(read("drizzle/migrations/0333_comprobacion_aplicacion_0331_0332.sql")).toBe("SELECT 1;");
    const archive = paths[1].replace("0022_refacturar_proforma_abre_edicion.sql", "meta/_journal.json");
    expect(JSON.parse(read(archive)).entries[22]).toMatchObject({ idx: 22, when: 1792518064767, tag: "0022_refacturar_proforma_abre_edicion" });
    expect(JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries[22].tag).toBe("0022_cotizacion_comercial");
    const historical = read(paths[1]);
    expect(Buffer.byteLength(historical)).toBe(3307);
    const body = historical.split("AS $function$\n")[1].split("$function$;")[0];
    const cancelar = "  UPDATE public.proformas SET estado_proforma = 'cancelada' WHERE id = p_proforma_id;\n";
    const scopeFiscal = `  IF v_old.evaluacion_fiscal IS NOT NULL AND v_old.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_AJENA' USING ERRCODE = '42501';
  END IF;
`;
    const ajustado = body.replace("  IF NOT public.has_any_role_efectivo", scopeFiscal + "  IF NOT public.has_any_role_efectivo")
      .replace(cancelar, "").replace("  UPDATE public.conceptos_venta", cancelar + "  UPDATE public.conceptos_venta");
    const actual = read("supabase/schema/baseline.sql").split("CREATE FUNCTION public.refacturar_proforma_rpc(")[1]
      .split("AS $$\n")[1].split("$$;")[0];
    expect(actual).toBe(ajustado);
    expect(historical).not.toContain("public.crear_proforma_atomica(");
  });

  it("reconstructs the new sources in journal order without rewriting immutable SQL", () => {
    const current = HISTORY.slice(4);
    const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json"));
    expect(current.map(item => item.file)).toEqual(journal.entries.slice(26).map(
      (entry: { tag: string }) => `${entry.tag}.sql`,
    ));
    for (const item of current) {
      expect(readFileSync(`scripts/ci/drizzle-history/${item.file}`)).toEqual(
        readFileSync(`drizzle/migrations/${item.file}`),
      );
    }
    // Both preparers execute the verified listing, rather than a disconnected map.
    for (const preparer of ["scripts/ci/rls-prepare-db.sh", "scripts/db/local-verify.sh"]) {
      expect(read(preparer)).toContain('node scripts/ci/drizzle-history/control.mjs list');
      expect(read(preparer)).toContain('done <<< "$isolated_history"');
    }
  });

  it("preserves main 0035 and chains the unapplied tenant correction after it", () => {
    const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries;
    const main = JSON.parse(read("drizzle/migrations/meta/0035_snapshot.json"));
    const tenant = JSON.parse(read("drizzle/migrations/meta/0036_snapshot.json"));
    expect(journal[35]).toEqual({ idx: 35, version: "7", when: 1793990589446,
      tag: "0035_cotizacion_aceptada_hasta_confirmar_embarque", breakpoints: true });
    expect(main.id).toBe("90955556-e21a-46cd-8666-4f951eb6aabb");
    expect(tenant.prevId).toBe(main.id);
    expect(tenant.id).toBe("6f451a18-2f84-43b6-9775-d57c523aae02");
    expect(journal[36].tag).toBe("0036_cotizacion_handover_tenant_scope");
    expect(journal[36].idx).toBe(36);
    expect(journal[36].when).toBeGreaterThan(journal[35].when);
    expect(read("supabase/tests/_guards_manifest.txt").split(/\r?\n/)).toContain(
      "supabase/tests/cotizacion_aceptada_hasta_confirmar.sql",
    );
  });

  it("chains the unapplied special-quote fix after main 0036 with a strict timestamp", () => {
    const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries;
    const tenant = JSON.parse(read("drizzle/migrations/meta/0036_snapshot.json"));
    const special = JSON.parse(read("drizzle/migrations/meta/0037_snapshot.json"));
    expect(special.prevId).toBe(tenant.id);
    expect(special.id).not.toBe(tenant.id);
    expect(journal[37]).toEqual({ idx: 37, version: "7", when: 1793990589448,
      tag: "0037_cotizacion_especial_trigger_permissions", breakpoints: true });
    expect(journal[37].when).toBeGreaterThan(journal[36].when);
  });

  it("preserves the upstream coordinator migration before the unapplied margin fix", () => {
    const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries;
    const special = JSON.parse(read("drizzle/migrations/meta/0037_snapshot.json"));
    const coordinator = JSON.parse(read("drizzle/migrations/meta/0038_snapshot.json"));
    const margin = JSON.parse(read("drizzle/migrations/meta/0039_snapshot.json"));
    expect(coordinator.prevId).toBe(special.id);
    expect(margin.prevId).toBe(coordinator.id);
    expect(margin.id).not.toBe(coordinator.id);
    expect(journal[38]).toEqual({ idx: 38, version: "7", when: 1794002479398,
      tag: "0038_coordinador_fijo_por_cliente", breakpoints: true });
    expect(journal[39]).toEqual({ idx: 39, version: "7", when: 1794002479399,
      tag: "0039_cotizacion_margen_moneda_homogenea", breakpoints: true });
    expect(journal[38].when).toBeGreaterThan(journal[37].when);
    expect(journal[39].when).toBeGreaterThan(journal[38].when);
    expect(read("supabase/tests/_guards_manifest.txt").split(/\r?\n/)).toContain(
      "supabase/tests/cotizacion_margen_mxn_sin_tc.sql",
    );
  });

  it("matches only the reviewed margin helper in the independently regenerated baseline", () => {
    const source = extraerFunciones(read("drizzle/migrations/0039_cotizacion_margen_moneda_homogenea.sql"));
    const baseline = extraerFunciones(read("supabase/schema/baseline.sql").replaceAll(
      "CREATE FUNCTION public.", "CREATE OR REPLACE FUNCTION public.",
    ));
    expect(source.map(definition => definition.firma)).toEqual(["_cotizacion_margen_pct(uuid)"]);
    // pg_dump quotes the exact GUC identifiers; preserve every other attribute/body byte.
    const dumpedSource = source[0].cuerpo.replace(
      "SET search_path TO pg_catalog, public, pg_temp AS",
      "SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS",
    );
    expect(baseline.find(definition => definition.firma === source[0].firma)?.cuerpo).toBe(dumpedSource);
  });

  // These cases mutate only the indicated paths. Restore them before the next
  // case instead of copying the entire migration history hundreds of times.
  describe("per-migration integrity", { concurrent: false }, () => {
    let root: string;
    beforeAll(() => {
      root = createFixture();
      return () => rmSync(root, { recursive: true, force: true });
    });
    afterEach(() => {
      // Also catch leftovers that could make the next negative case pass spuriously.
      readIsolatedDrizzleReplay(root);
    });

    it.each(HISTORY.slice(4))("pins source and fixture bytes for $file", item => {
      const originals = ["scripts/ci/drizzle-history", "drizzle/migrations"].map(prefix => {
        const file = join(root, prefix, item.file);
        return { file, content: read(file) };
      });
      try {
        for (const { file, content } of originals) writeFileSync(file, content + "\n-- drift");
        expect(() => readIsolatedDrizzleReplay(root)).toThrow(/hash mismatch/);
      } finally {
        for (const { file, content } of originals) writeFileSync(file, content);
      }
    });

    it.each(HISTORY.slice(4))("rejects deployment admission and missing fixture for $file", item => {
      const eligible = join(root, "supabase/migrations", "20990101000000_renamed.sql");
      const isolated = join(root, "scripts/ci/drizzle-history", item.file);
      const original = read(isolated);
      try {
        writeFileSync(eligible, original);
        expect(() => readIsolatedDrizzleReplay(root)).toThrow(/deployment-eligible/);
        rmSync(eligible);
        rmSync(isolated);
        expect(() => readIsolatedDrizzleReplay(root)).toThrow();
      } finally {
        rmSync(eligible, { force: true });
        writeFileSync(isolated, original);
      }
    });
  });

  it("fails closed if a fixture or its source changes, even together", () => {
    const root = fixture();
    const item = HISTORY[0];
    for (const prefix of ["scripts/ci/drizzle-history", "drizzle/migrations"]) {
      const file = join(root, prefix, item.file);
      writeFileSync(file, read(file) + "\n-- drift");
    }
    expect(() => readIsolatedDrizzleReplay(root)).toThrow(/hash mismatch/);
  });

  it("rejects missing recovered history and deployable copies", () => {
    const root = fixture();
    writeFileSync(join(root, "supabase/migrations", HISTORY[0].eligibleName!), read(join(root, "scripts/ci/drizzle-history", HISTORY[0].file)));
    expect(() => readIsolatedDrizzleReplay(root)).toThrow(/deployment-eligible/);
    rmSync(join(root, "supabase/migrations", HISTORY[0].eligibleName!));
    rmSync(join(root, "scripts/ci/drizzle-history", HISTORY[1].file));
    expect(() => readIsolatedDrizzleReplay(root)).toThrow();
  });

  it("rejects renamed deployment copies, including recovered history", () => {
    const root = fixture();
    writeFileSync(join(root, "supabase/migrations", "20990101000000_renamed.sql"), read(join(root, "scripts/ci/drizzle-history", HISTORY[1].file)));
    expect(() => readIsolatedDrizzleReplay(root)).toThrow(/deployment-eligible/);
  });

  it("requires explicit isolated scope and rejects extra isolated admissions", () => {
    const root = fixture();
    const path = join(root, "drizzle/replay.json");
    const entries = JSON.parse(read(path));
    const isolatedEntry = entries.find((entry: DrizzleReplayEntry) => entry.file === "0023_margen_minimo_utilidad_rpc.sql");
    expect(isolatedEntry).toBeDefined();
    isolatedEntry.scope = "production";
    writeFileSync(path, JSON.stringify(entries));
    expect(() => readIsolatedDrizzleReplay(root)).toThrow(/mapping mismatch/);
    isolatedEntry.scope = "isolated-ci";
    entries.push({ file: "unreviewed.sql", scope: "isolated-ci", replays: [] });
    writeFileSync(path, JSON.stringify(entries));
    expect(() => readIsolatedDrizzleReplay(root)).toThrow(/Unreviewed/);
  });

  it("cannot satisfy isolated reconstruction with the canonical map or no verified map", () => {
    const entries = (JSON.parse(read("drizzle/replay.json")) as DrizzleReplayEntry[]).filter(entry => entry.scope === "isolated-ci");
    const isolated = readIsolatedDrizzleReplay();
    expect(scanDrizzleReplay(isolated, new Map(), entries, isolated)).toEqual([]);
    expect(scanDrizzleReplay(isolated, isolated, entries).map(v => v.check)).toContain("DR7");
    const changed = new Map(isolated);
    changed.set(HISTORY[0].file, changed.get(HISTORY[0].file)! + "\n");
    expect(scanDrizzleReplay(isolated, new Map(), entries, changed).map(v => v.check)).toContain("DR7");
  });
});
