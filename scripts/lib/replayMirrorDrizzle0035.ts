/** Bounded model of the reviewed dynamic patch, not a general SQL interpreter.
 * Source bytes and full preimages are mandatory. No mirror/snapshot is an input.
 * Runtime PostgreSQL replay remains authoritative for trigger/ACL/behavior checks.
 */
import { createHash } from "node:crypto";
import { huellaDefinicion, type indexarMigraciones } from "./replayMirror";
import { normalizeSql } from "./replayMirrorSql";

export const PATCH_0035 = "0035_cotizacion_aceptada_hasta_confirmar_embarque.sql";
const SOURCE_HASH = "9565c53c94e45d33bdf96242937dbaa0036dd7b122f0b7018739b0fe5128c277";
type Index = ReturnType<typeof indexarMigraciones>;
type JournalEntry = { idx: number; tag: string; when: number };
const patches = [
  { signature: "crear_embarque_borrador_core(uuid)", migration: "20261012224500_fix_conversion_puertos_uuid.sql",
    preimage: "010942b342450d07789d40d008f685296932ed78bd62294188ea641de6f3c663",
    old: "SET embarque_id = v_embarque_id, estado = 'En operación'::estado_cotizacion, updated_at = now()",
    next: "SET embarque_id = v_embarque_id, updated_at = now()", occurrences: 1 },
  { signature: "sync_cotizacion_embarque_link()", migration: "20260901001000_fix4_n1_papelera_libera_cotizacion.sql",
    preimage: "91dc157fab71e2277c2f4a21b589bd06abb30ca948a64ffde2870807a734cb5f",
    old: "NEW.estado <> 'Borrador'::estado_embarque",
    next: "NEW.estado NOT IN ('Borrador'::estado_embarque, 'Cotización'::estado_embarque, 'Cancelado'::estado_embarque)", occurrences: 2 },
] as const;

function verificarFuentePosterior(sources: ReadonlyMap<string, string>): void {
  // Pin later sources independently. These must not redefine either modeled target.
  const posteriores = [
    ["0037_cotizacion_especial_trigger_permissions.sql", "e398f843fa18c56f4cfd222d6329c24c3e259c406b817dbac2d7bab5fbb62eb0"],
    ["0038_coordinador_fijo_por_cliente.sql", "6df25cd241868aea34f5d245db90ddc7de931b0fcce5268795eaf22706802c93"],
    ["0039_cotizacion_margen_moneda_homogenea.sql", "4d20a86450c946c2d73845dbf41ff93d4fb93490243f8967737d1165bd163f79"],
    ["0040_coordinador_permission_boundary.sql", "b50b05b0f00dad9cac4ad6257ef8fa7676eca1a51e686513947e53425723fa6a"],
    ["0041_prospecto_housekeeping_historicos.sql", "4bc3ec9e2f34c10bd7091e8f1b9eb5e3458dce2b3f6d7664d8eec129fd27fd53"],
    ...REVIEWED_FORWARD_FIXES,
  ] as const;
  for (const [file, expected] of posteriores) {
    const sql = sources.get(file);
    if (!sql || createHash("sha256").update(sql).digest("hex") !== expected) {
      throw new Error("Drizzle0035: unreviewed later source");
    }
  }
}

const FORWARD_0051_SHA256 = "0dd5e001a5a86dbb87e8f5c200fe2226ae2b948aebcc23ec9e795365de64e938";
const REVIEWED_FORWARD_FIXES: ReadonlyArray<readonly [string, string]> = [
  ["0042_periodo_cerrado_campos_derivados.sql", "f342ee211925de673df88f4bcc6343e0ca0a33c2cab34659fe0972b49d929d65"],
  ["0043_bitacora_no_falsificable.sql", "54de7ba7ff1cee2d1850a3db1557e991780b963351e0724d5729549eea8964ac"],
  ["0044_efe_xml_hash_unico_vivo.sql", "c8b73a21472318ffffaa5a9dcb7d5ce5160d80bee15668c82962c0b8d5bbe44f"],
  ["0045_provision_owner_sin_membresia.sql", "bd14472b11d4009f5439daf045e3703d0fe3910cb73dce650c160956e62c23b6"],
  ["0046_cerrar_funciones_internas_abiertas.sql", "fbb3f321e91f0ffb29098ff38e16c9ac0424d1f7c21ed9a5e97950e015d15001"],
  ["0047_rls_auth_uid_initplan_backport.sql", "49f067b89ca5bdbc31299d621e05279639862799d0892d71cbce3cb8ea09d22a"],
  ["0048_limpieza_indices_duplicados.sql", "9e135244f1f96d2b03e2abc35c3deb1efa3d44f3ee85162f52cf16eecfba7645"],
  ["0049_liquidaciones_lectura_finanzas_gerentes.sql", "7ba8e14da36f37a6559f05cf427a7d1e1e9dc495fed332b9f387f75c5d589d64"],
  ["0050_registrar_evento_tracking_embarque.sql", "da871c7f6eb9dfd3811302783470944a3c397167b09341efd7d617bb33db6753"],
  ["0051_procesamiento_facturapi_webhook.sql", FORWARD_0051_SHA256],
  ["0052_envios_proforma_recuperables.sql", "872fa26220264cf26cf2a85c0ae41b274e9361979540d76a8656502b0700faba"],
  ["0053_provision_membresia_atomica.sql", "4b519d836748bf04174aae1353f1ab160996904ff6d180b001e587c4b492231e"],
  ["0054_conteos_sidebar.sql", "3a3ffebc64c70e50b1619e24a2b7746975ff677477360d5b9fffe2ddee0ce1f8"],
  ["0055_embarques_paginacion_filtros.sql", "5cfc15700522c72741948cd7de594b9e573a1d0dbbd30a43cb67411be62ba9d1"],
  ["0056_facturacion_bandejas_ligeras.sql", "454907329cdf6a2b40f3937ebc9b0b3980af07bb1c9326e88e39d7d5493bad62"],
  // Pricing fingerprints/validation and broker objects do not redefine either0035 target.
  ["0057_pricing_vinculo_huella_rls_initplan.sql", "418eb056e2e30a488be88bf711259f462216fd1f16cb29feb1392237d5e5a7fd"],
  ["0058_pricing_faltantes_texto.sql", "3b0196cb6c7c9bcfd88a6b0622e90db76a17bcf36a0e8100313c3f6a69739686"],
  ["0059_broker_rol.sql", "d80bad1a5b76ba0e876b8b7c4622d2a26f7eda8bb3ea663b1d494f1cff86762c"],
  ["0060_brokers_fase1.sql", "fcf2fcc01c4c71d80224d962976f784bc682489b1a1531dee93834f1a4091084"],
  ["0061_broker_fuente_lead.sql", "f1fbf03a094b69149fc3d14286a3b7ecb2f7be64c718fbd1691a0109ffd2c60f"],
  ["0062_brokers_fase2.sql", "057122277de7e92edcfcad6c67511f384207b9769b9275fb999af88a66807e84"],
  ["0063_brokers_fase2_lecturas.sql", "8a8df55a3159251618bb2e6b2c82769827e959b7b7d06015f70b47c0eca9e1a7"],
  ["0064_brokers_fase3_comisiones.sql", "f4a4e3b36bdeb884554a340ed686bf1d9c746b8e851c6ce39e4a5aac2cdbcc51"],
  //0065 only adds the four restrictive tenant policies.
  ["0065_brokers_tenant_scope.sql", "5b8a4cf0909e4df7c578bdd601a56cdb49bd8cc41738bc21e55081bd5e849b89"],
  // Independent invoice reads, trigger ACL closure and the fiscal-profile domain;
  // none redefines either quotation/shipment function modeled by this module.
  ["0066_facturas_filtros_globales.sql", "ac331d449940dae8b2b2e80d1771e66d3c3d6157c9925080b18daa5c7fee4d2f"],
  ["0067_broker_trigger_acl.sql", "c1e04873d1bdb4a5d89fbb4837f6a0dcc33c07bb241b9d7963ba63e80aebdad9"],
  ["0068_perfil_fiscal_emisor.sql", "b9ff6b1ea3bcfd3add4fe4829a4ff8f7731a8181181e8fd06a8acb5ade3c7cd1"],
  ["0069_isr_resico_contrato.sql", "7975e33aa3d03aaaa4838aef8cf56aeb77472843aa67347f2d9b540358f83aae"],
  ["0070_factura_resico_totales_agrupados.sql", "04a26c4b1d084b4a98d7d41f5a71db0f15d6f30a34933e4c6b4c7899be3f956c"],
  ["0071_isr_resico_cotizacion_embarque.sql", "685e1ec8bc30f56771d8284089f37fa0a363df8d71a2b0d0da389f0411f14104"],
  ["0072_isr_resico_revision_embarque.sql", "5204233d11421deda09b914b71e746b2607e89ac5a849f00e0633e26b58a3871"],
  ["0073_isr_resico_proforma_normal.sql", "dd198ea737366b1a53d121c426b90603df582fc2c9f7334fff9a62682ad6ae8f"],
  ["0074_isr_resico_consolidacion_proformas.sql", "331b1e84456ee357c4c67dc8c490762316d8ebb3ba2bb9f62031ac4c63e86fbd"],
  ["0075_isr_resico_conversion_proforma.sql", "c9d7455fbc7373c50577ac5fb6e715d28467b4508c2effd4ecf75f93a9ae7b9e"],
  ["0076_isr_resico_factura_manual.sql", "3ac5dcd38f14c52fe11199a0791be62c6796d71f3defd133b5be8ea2de827c8b"],
  ["0077_isr_resico_intentos_timbrado.sql", "b88e723859b4a9398edcf50f19c0b348b93f22d7d3a952f213dd7c872efcbd80"],
  ["0078_isr_resico_recuperar_timbrado.sql", "8430edc3ef77b9b76072095a7ce1a4f8a87338291146a2ba7d376956bb3e9283"],
  ["0079_isr_resico_cobranza.sql", "1fc2d8d6ce3704a4523d8f71f287adedd931f6c4aceb85ace433d3d382461ef0"],
  ["0080_isr_resico_timbrado_notas.sql", "fe4f54521ba3e3d057e401cbf4608a5cc7d57e49cb040f1000940880c410e4d4"],
  ["0081_isr_resico_timbrado_rep.sql", "8d3027e3b135952bfd035470929b63f77ac82f07b719e17b22781f009a210a21"],
  ["0082_isr_resico_reemplazo.sql", "af04b637e4ad3918e3ec0e4143c34bee3a4d902e1a039c91ebe017df9ef2f4fb"],
  ["0083_selected_security_internal_helpers_snapshot_writes.sql", "60296254ddc720ad9274b2b02159299456cb550121729dd4ca077c5332608f5d"],
  ["0084_brokers_tabulador_comisiones.sql", "4398728bdeebc6531f5802ab90e36dd2979bd70c9f02ae85f537f262e14d5e48"],
  ["0085_broker_alta_prospecto_propiedades_empresa.sql", "053f6b4451d3a09db4709689809b1ea79626a20549dea21fcc1b4b156a61aa38"],
  ["0086_empresa_prospecto_externo.sql", "96941879ff2d3bc1a7e99c1fcd046a9309df757d54d5b7449ea85bd514e08e75"],
  ["0087_oportunidad_vendedor_externo.sql", "fc4517a9f841603d94f63e429a164cccdb569d1fd7332504432caa0f53f43bfe"],
  ["0088_oportunidad_vendedor_externo_guard_null.sql", "f32350bb0c10024ea0d01a1a44cf16a43b99f0affea43317810ff105b3584f32"],
  ["0089_brokers_comision_exclusiva_sin_kam.sql", "2144d011267284843d8ce8c9ea46896bed523d1346962fe981582397ed6916f3"],
  ["0090_lectores_membresias_y_libro_respetan_rls.sql", "70fc855d14638ef45bbf16cc61afb5538f51da01db6a1508b629cf03ac3cf59e"],
  ["0091_demoras_y_pago_detalle_acceso_protegido.sql", "6cd632a9dee6233f43e4c5d606b560bfb7c172298ebac71306d096a0d586faf0"],
  ["0092_auxiliares_seleccionados_acceso_protegido.sql", "ad83fb3851f436fa2d4469126b386010eb3afed6699a83d16aa0c612921a8c79"],
  ["0093_actividad_embarque_bitacora_misma_organizacion.sql", "d52a1a33ce842b6eb7887747df3922476235fe718a652d4977690c478e7a6fff"],
  ["0094_autoridad_local_avisos_seleccionados.sql", "54b2177cafedd41c05dfb255336480896eb7bb586362d3fd7d0930be4f3a271b"],
  // Pricing SLA and tariffs do not redefine either shipment transition modeled here.
  ["0095_pricing_sla_horas_habiles.sql", "611bd54dbb6de477a293099f946d86bf94a5b1ff2fcab35d5bf73a319a951fc8"],
  ["0096_pricing_submodalidad_incoterms_modo.sql", "804a63bcdce6e9aac0c126303d7fe14c7371be7189b68ca109b555fa247ad192"],
  ["0097_pricing_plazos_por_modo.sql", "6320a8c282720b1ef4526c8f6bdee59f1b9e96a3e5d5db0ea799ab86fdb79d43"],
  ["0098_pricing_lcl_imo_modalidad_negocio.sql", "edbf9d524ee7317c0def6cdddd6c57f865a653978e33aacb025596f5651c9bb7"],
  ["0099_recargos_base_por_unidad_o_embarque.sql", "3ecec21d9118c5a056ba41b5fa3126984619d26706e1b2ab7ec0dabe712a4021"],
  ["0100_tarifario_aereo_terrestre_base.sql", "6d3af90a1789af2154a484f7c4b11b5fc0973cddb3fbcf9e7dc6ff00433b478e"],
  ["0101_tarifa_multimodo_moneda.sql", "543986869b63ec4fa25ec34426b808e73398fdf7233ae1dcf7b9df97205c02ef"],
  ["0102_pricing_banderas_aereas.sql", "88d10454835d9bab3c0e5793ab33f3cc693bef33b15f70c5a96eb77563a317ff"],
  ["0103_cotizacion_banderas_aereas.sql", "a3c832d6f963f47d679f5ebd459567bb70f7317012cccdbefb5576953192e1bc"],
  ["0104_costeo_tarifa_tramos_tenant_scope.sql", "81588859e3f96db447c1c4434b602dbbd9a8ffaac829e50fb9afd7621eeaf39c"],
  ["0105_tarifa_aerea_escalas_reorden.sql", "5603a48d33b5f7f4e260b8b4d3c5b7294444a02c0790d310ed95fe909b27d0de"],
  ["0106_recargo_minimo_proveedor.sql", "7f171df29599c839bae60d23610e4d1960d877f93da9ded91db6bb7328fe6438"],
  ["0107_pricing_solicitud_terrestre.sql", "05e74bac735c09c4a9c37c25a2392bff0902d77db2ba49cf3903972cd6f03da3"],
  ["0108_pricing_fase5_operacion.sql", "94ee8ac23a955fa078d9ce0b724e72a3456e13a008aff71eb2503a240ad62c31"],
  ["0109_pricing_modos_tenant_scope.sql", "7931d640d25178d77af48ae1bbffcde9b34e34a1b7c4dd53399a89994882ffec"],
  ["0110_pricing_msds_pdf_obligatoria.sql", "9ba1b18abea257c07bc4ac483686e5d3b83388197be83aecd096c1ed7cb3f851"],
  ["0111_pricing_fase6_recotizar_costo_real.sql", "646fc37d2b6428798cbeb98a2d70cfd3ce74f13918ca56717c0e24aa0eec9fe2"],
  ["0112_pricing_recotizar_vigencia_columnas.sql", "8c2f7367c80ae13a0747c173c0005de23b890cc3305d072445615f1fc9b3095b"],
  ["0113_pricing_motivo_perdida.sql", "c0a04ba208d3e81a57df6bda6f4d10a4f56ebedc9126f30176949fb006bff261"],
  ["0114_recargos_local_internacional.sql", "607db7123b62df949c0162ede35608a688ae0525b2d9fba1c37bb81b7397e850"],
  ["0115_correcciones_auditoria_negocio.sql", "7d8e621253101972e0acca55f52d1459969bb50b3e69cbb99749590313bb65c9"],
  ["0116_pricing_vinculo_repin_politicas.sql", "197429e356f262228762eb7148d69b91d64ed9689b9e67817163b33c8cc8cbe8"],
  ["0117_ct071_omitir_egreso_conciliado.sql", "e5446087622f73c236a5cfc1b428da294b8cb3c28a9e235e5d369cff89df7d77"],
  ["0118_ct071_confirmacion_tesorero.sql", "b6f5ba0171bc53231ed49b5191a69e8bdea37c9f713d6ff8a22876e5a7baf858"],
  ["0119_cxp_alcance_aprobacion_edicion.sql", "16332a9972869e9d36d8a6209a6455e29530a47f3b1fdb8047b9a9a02d9cab0d"],
  ["0120_co068_fecha_efectiva_entrega.sql", "662cd4fe22e2d41870521807f600082014059f1dc05be2b2acaed3b3dc68218f"],
  ["0121_or041_cartera_cxc_al_corte.sql", "843a338b8b2f9b7126345fb4a767b9d7ac9d90569a870b5e802c7ddf6069375a"],
  ["0122_arquitectura_captura_conciliacion_portal.sql", "38d4de2834de77503813f6adfdf957e59bfa671007f5d0e045fd0426c038a611"],
  ["0123_correcciones_auditoria_integral.sql", "93625e7ae03d6eb7bbbf804311037439fe04ccd16a269bda40751255b03c78bb"],
  ["0124_crm_vincular_adopta_moneda_oportunidad_vacia.sql", "84e652a4f72992e4e9017bb5470449a0eb87531ce16ff0935f3e0e3052aa5a37"],
  ["0125_conciliar_movimiento_pago_auth_error.sql", "0df7f335770c97c9532b81abb6cb82453ce844213ad628125c3094fb45848ae4"],
  ["0126_conciliar_movimiento_pago_auth_error.sql", "0df7f335770c97c9532b81abb6cb82453ce844213ad628125c3094fb45848ae4"],
  ["0127_cxp_pago_bloqueo_sobregiro.sql", "7ca49552c01e44d9ac2ca35e37016f2477a0bfaa942d797f57e5ef82fcb76bc9"],
  ["0128_tarifa_cxp_reconciliacion.sql", "799900eb890c0e8c58a07fa334986c0d84732548816c7b2f018e674a988ea347"],
  ["0129_demoras_autorizacion_admin.sql", "8e90497b267968833b5d3ca1fb458a8ce4db2484fc20295af12660dce126ce70"],
  ["0130_security_hardening_dic2026.sql", "0af47426baf21c4a5adb2de1ffe420f3398e3651312ab43a49c2c678a4ba150c"],
  ["0131_pago_proveedor_tc_finito.sql", "4caa28c39cb94f1d4e32a9f6a28b4662a7fce071dba36a76cbee3429611fdef6"],
  ["0132_broker_helpers_service_role_only.sql", "ff3c77fbf096c0d79c3c58675fc9e6ed71156a2bab233cbeba35bf7c5147acd5"],
  ["0133_close_exposed_secdef_rpcs.sql", "0f1b76a8c31576177a8875d5b748a683f1369dab7d6caa947c80918af1e7585b"],
  ["0134_close_remaining_secdef_rpcs.sql", "bcc56d4893c63b55af329241e4ffbeafd80d6e3a450027a46e2a13598d83798c"],
  ["0135_pnl_y_demoras_consistencia.sql", "1d9d10b88cb92f35dd01718ea828c0bd446f31db06c4547f1e151f4fee1d9876"],
  ["0136_money_audit_rbac_y_consistencia.sql", "ae6e7ffa8fc8fb00b09a6ee790c194410227eabb2f931d6f242fda31a66e8a99"],
  ["0137_fix_0136_sql_guards.sql", "eee233d1f8f9377eedcc024cb16432057f741ec8081d89ec840f0849e42da913"],
  ["0138_pago_programado_reintento.sql", "be93b04812e3550476d482709e977b36a4bc883e323399bdea9c3db606879f7b"],
  ["0139_pricing_disponibilidad_vinculo_cliente.sql", "45da4d6d772bc31bc043265a4c7d4aca04e186c5d28c9ebb18cc24936c73a6cb"],
  ["0140_cotizacion_prospecto_origen_pricing.sql", "ffe7e861a54680320cc2409ce35fcd55c883f4d1de8c3b7195b55c37ecdf8d32"],
  ["0141_demora_decision_revisada.sql", "b3b9c6084c6a00f7a596c253255a0050841a945a31adc053a7e220ab88d57bd7"],
  ["0142_demoras_preservar_decisiones.sql", "2895b10fcae72c766313fd3791206c6aa2f13945bc842b5858bb5cd9cc243c45"],
  ["0143_handover_reasignacion_revisada.sql", "20df6ecfa2a57183d2afe4d9639f2a5cb780e6adbaf569c651fa11259732dac3"],
  ["0144_saldo_cartera_cliente.sql", "004b49c018a3a2d0e11d8421459e8ee95ada31a899e2ec986e89e244fe0425f9"],
  ["0145_umbrales_reconciliacion_atomicos.sql", "c42eb9673a278c77c9b7af70f9ac8c24192b05c5567ef581b561b7442e5132e5"],
  ["0146_pago_programado_moneda_revisada.sql", "fc8c2f7dc09ed4f6138ab301634691533fff5f3b75c4d09e2c6fefd8e286fb1b"],
  ["0147_0138_pago_programado_reintento.sql", "1e8dd490037e3ce911844b656b96f86abb1bda91921d6bbd9419e6e0b9bc33a7"],
  ["0148_cotizacion_tarifa_futura_handover_programado.sql", "d2585b79c575c43b25ab1e6af4cca0e0042d375224e8a20a731049f8d05d1648"],
  ["0149_reevaluar_abonos_y_pagos_programados.sql", "937a4fd482e4c1e5852ae6b2069fecddc4c85abf37fdacfd5afb16a664607613"],
  ["0150_broker_paginacion_y_totales.sql", "ecd236a675ba53219207a9904b8828915bfd7eddf320b279b42c0f668138d828"],
  ["0151_pricing_fcl_y_peso_validado.sql", "52fa3c213ea7eabf20f15e8346d1ddada3131067b99998871a27fa5d45ba71d6"],
  ["0152_comprobacion_journal.sql", "b62fc1202cee4ab10201016a1a23dc60a5c698052ea7e8b0899bb63587648379"],
  ["0153_correcciones_auditoria_116.sql", "27fa30fd9027020c49bb26f9275b4fb96aadc61cd2192c85672292229d910d46"],
  ["0154_proveedor_agente_y_reglas_auditoria.sql", "7ef9e28d5fd99ccbec7ba68bc17cddd1f9f12b376b59c4b8999c9acc16fd1a29"],
  ["0155_correcciones_auditoria_38.sql", "bb0d0c39fe075c72062cda6db410cdbcd8650620a90c556895e20fbc1792d61a"],
  ["0156_credito_saldo_redondeo_centavos.sql", "b7c19867c48df37573c725a699646f22c7ffd14bd6792de26131283da0dbfcde"],
  ["0157_librepaq_integracion.sql", "43e7e139a04bbfaf7d877c7c270f10fbe2ff44467b1e3af1a1fe34e4ae99fc1d"],
  ["0158_librepaq_fuentes.sql", "8ad9f1cc82dceb1104fadc70f8e78ce87d7f212a05f2be600895754acb9bd4b2"],
  ["0159_librepaq_pdf_extranjero.sql", "0c62ff259db413d08f2e6e922b5a2ea99c9efe98645a341db1202481a22057a8"],
  ["0160_librepaq_redondeo_documento.sql", "7f0631912e4697c1cd2fdc4565b58a324f5dfe79bf89999a63f9d153d2df6448"],
  ["0161_librepaq_baja_fiscal.sql", "705345873a9c7c0e2c3a4eb1268ec121e6046dd61cffd3579d5aa8bcc1c0d850"],
  ["0162_librepaq_apertura.sql", "712fa004b37ea1d02811ebe923c0ec2624159a0f59de01a6e4514cfd290b172f"],
  ["0163_librepaq_parciales.sql", "e435f0db37ec78f78db8419407c1c8c2f204990bb33bdf9d4c3b590aa6e87487"],
  ["0164_librepaq_rep_lote.sql", "58103f174c50adb728e3d6a643202546c42f8cc72f06c9313f03fa3868a3d579"],
  ["0165_librepaq_ajustes_y_reproceso.sql", "842c1b790a1b6e045578577304b5cc8f21d33330161cb46b9e30a977601a707e"],
  ["0166_librepaq_terceros.sql", "466e971554859bd8acec11bdbe775ea4a6752bfb2e9e6c545b2a51b44c35eabd"],
  ["0167_librepaq_valuacion_pagos.sql", "42b5898e944ee9bc95dbc379651a0acd4e4e863a32abbcc98d64df8e0418e0fa"],
  ["0168_librepaq_fechas.sql", "15522c281df44c53824a7aa8cf51882c327d98a280a696dd920497c515e31bba"],
  ["0169_librepaq_liquidaciones.sql", "e00213b75a6ef5268c30d303692c08ff56a3124395b26b7bc46b7efdacaa322e"],
  ["0170_librepaq_origen_fechas_y_divisas.sql", "cdbf2de5cda1a63203c6fefd5382ea4ec111e6f2b5c9fa6054508bc18e180a5a"],
  ["0171_librepaq_centavo_anticipo.sql", "32fd13f3fc05df390d0d8912c8c3635f461f4213a3b9c0f84633d68d4bbbb101"],
  ["0172_librepaq_integridad_contable.sql", "467fec088e9acf37698fdddd737dcf0fb9566f4b96a8d703d7a06e7cc7a5ed61"],
  ["0173_librepaq_recuperacion.sql", "82ed1a204386b001a3926290ff971131485f41fc05fb90f20dcdc453b4e7824c"],
  ["0174_librepaq_bancos_sin_saldo.sql", "07e6f6dc29c3c47a3a5f65a5ec61e40576b114b6788f639100970ea808f6d558"],
  ["0175_librepaq_relectura.sql", "0aaf3ac1f2786b4422b4deb1059479d70b3c3b15b47f883e79dae1e4e1437aea"],
  ["0176_librepaq_administracion.sql", "600b3e3015eeb818ce4b22b953dcd6b60df834713a25a6a9f05cf70edfd84639"],
  ["0177_librepaq_pendientes_cierre.sql", "35af65dd9474ca663ff386fcb376d184c667ebda42fe6899f39eb095e739dab6"],
  ["0178_duplicar_cotizacion_folio_prospecto.sql", "74aec3ec5ed46f112311c0a9947f7675e5f0a9e790bb619f8ba34b956653aee7"],
  ["0179_cotizacion_tc_embarque.sql", "cd5ddc6f2e81994a281d578871eabfe2b7c9a44e39cf4f6b0dbdf7b039ad98b6"],
  ["0180_librepaq_ampliar_corte.sql", "1527b4d186ff504e5a6fa3faddf5937e0679f2936178f5fd1ff6f414b457bf63"],
  ["0181_librepaq_semilla_idempotente.sql", "b0c3a911cc83fd8a4ca7642e0926808429061c18724d5c626822ff7cb3d50958"],
  ["0182_auditoria_cxc.sql", "bbd61aef267b1ec30fa6eb9488d6c4a670d2bfd4e585bc72893a077783cacca0"],
  ["0183_auditoria_operaciones.sql", "2223970536ca1623d891845fa5cc6dfd6a8555f8e7a7dbd36fbb9fc326390efe"],
  ["0184_auditoria_comercial.sql", "af4f6ae8e1d281c5a15bd6a64ac4a85770811cea791b65c4c4705865443b9209"],
  ["0185_auditoria_tesoreria.sql", "2f3ce9d80a4d64119efa161b54e261fe423c6c035e7b72f7a18920dbd1484c20"],
  ["0186_almacenaje_modo_operacion.sql", "5dce1fbd62bdae99d9fef28880f09b10dbd826364edd6fa1ec18db56c361baac"],
  ["0187_almacenaje_pricing_y_servicios.sql", "a6c287aeecb9cd21c41531df00ec1b801bbe30b3f28f6ad58a6b8ce6e6c94382"],
  ["0188_almacenaje_operacion_y_portal.sql", "0a965636dec9166b75124190074f44ae95ee1c882e61435631af24693940d798"],
  ["0189_almacenaje_crear_tarifa.sql", "6a9e2a6edf0013339d6022e587961765eab929a37fb7859f97911516ff406f9a"],
  ["0190_almacenaje_validar_solicitud_pricing.sql", "84628591e7fa622cb990be95ec2e89f295ac11ae5d37a7880664bb14828ba135"],
  ["0191_almacenaje_responder_pricing.sql", "a486fb278ee58de652f3f15f98bf0bfd9f89fc23a640555bdf45e4b7aa010509"],
  ["0192_almacenaje_calculo_y_cierre.sql", "1aa73779273987e8ed5de3378da751376e9a0abf9d82d6430e452f9301bfe110"],
  ["0193_almacenaje_lectura_portal.sql", "ff093f1b2f91c8cae356fba9e2a43584d2ce82d0d0cca5a40060104c9ba0e6ee"],
  ["0194_almacenaje_movimientos_y_salidas.sql", "e5526583e8c3466356e506fbe442acd7dfcb86826375b6e5f9c541d4d9dcb367"],
  ["0195_almacenaje_vincular_agente_proveedor.sql", "d9f495286ea69314ab7c8fe55a71d81d5d0cd62f9028da4060afdfed9a73fc85"],
  ["0196_almacenaje_agente_obligatorio.sql", "2a0072cbf57d5381df32f527c5adbfd11501d6f42e8cbfb4f8c26511776a8cf9"],
  ["0197_almacenaje_confirmacion_conceptos_iva.sql", "b88b7803191a2e19a783976e53cd54a68e5ea484cc5bca0af147ff88974b3670"],
  ["0198_almacenaje_conversion_embarque_ubicacion.sql", "34481ed89d85095be47fd564adfc93a29b5e19bca340845496f499316b65216b"],
  ["0199_almacenaje_tenant_scope.sql", "43bd796bc199e15f57b55ff1a31ba80bf611ad16661cd3a357be501f8f8b7693"],
  ["0200_almacenaje_cargos_y_conciliacion.sql", "23819d955dbd70e5636c94d260faefd7499a99044f47a472bade87a9e05046aa"],
  ["0201_comprobacion_aplicacion_0200.sql", "17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a"],
  ["0202_auditoria_almacenaje_y_demoras.sql", "417aa33f71aa37ed791f4e8ad978be62066fe9359ccb4c223437bcc0d9ff25fc"],
  ["0203_comprobacion_aplicacion_0202.sql", "17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a"],
  ["0204_auditoria_r2_seguridad_y_operacion.sql", "9d0538ab5570920095933b2fd5c62f3bb602d251a1e32cfef32a65200fdfd622"],
  ["0205_comprobacion_aplicacion_0204.sql", "17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a"],
  ["0206_auditoria_r3_seguridad_rls_y_operacion.sql", "63820e95c2d16c36a3c841adb9ded0a2e6b19a1925d48f6c4391645662ebf466"],
  ["0207_comprobacion_aplicacion_0206.sql", "17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a"],
  ["0208_librepaq_historicos_por_mes.sql", "4b24aeeaaacb8a80ca513bb2a1d8585ee9c59e58c946549562c5fe348789d045"],
  ["0209_librepaq_paridad_de_tesoreria.sql", "78d501c9f9faf398e5a9f717af0b20d8364965fa0de5505d6f3cd6ddc4ddf4cf"],
  ["0210_librepaq_soporte_devengos.sql", "753e776ac5115c04ce89500dbc9068fe743ea8360ff3105130265dc2a22b3ae4"],
  ["0211_librepaq_diagnostico_origen.sql", "90e42b0f18bd6d0c432b20264fcbbf54bfdf0c0e8619a633ded439634207b242"],
  ["0212_librepaq_excepciones.sql", "a17a88ffa95dcacbccdbc3af3e5dbe92a0bbacce5f08fde1215a5e26fcadaa38"],
  ["0213_librepaq_cierre_mensual.sql", "60672090028c12cba37ffc712e3d1ccd9ae75503ea97fb3c4a8b6af725229945"],
  ["0214_sustitucion_cfdi_proforma.sql", "0c6ae808484767cf300015e8c9103619c1896318472ac1f71917ba3914ee907d"],
  ["0215_sustitucion_cobros_proforma.sql", "1f7deaabc443d8c0c2a086dda1fc1d17a3359b080bf036a51acea7edb01ac4cf"],
  ["0216_comprobacion_aplicacion_0208_0215.sql", "17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a"],
  ["0217_evidencia_bancaria.sql", "83a4e7f3637a6fb4ff7949e1efd20372d936eebaa3ab5aca7c01a37230bcb6a0"],
  ["0218_comprobacion_aplicacion_0217.sql", "17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a"],
];

function verificarOrdenJournal(sources: ReadonlyMap<string, string>, journal: JournalEntry[]): void {
  // The caller verifies every isolated source/mirror against HISTORY. Require
  // the actual current journal order too; a later migration needs fresh review.
  const current = journal.slice(26);
  const ordered = [...sources.keys()].filter(file => Number(file.slice(0, 4)) >= 26);
  const expectedTail = [PATCH_0035.slice(0, -4),
    "0036_cotizacion_handover_tenant_scope", "0037_cotizacion_especial_trigger_permissions",
    "0038_coordinador_fijo_por_cliente", "0039_cotizacion_margen_moneda_homogenea",
    "0040_coordinador_permission_boundary", "0041_prospecto_housekeeping_historicos",
    ...REVIEWED_FORWARD_FIXES.map(([file]) => file.slice(0, -4))];
  if (journal.length !== 35 + expectedTail.length || current.some((entry, offset) => entry.idx !== offset + 26
    || `${entry.tag}.sql` !== ordered[offset] || entry.when <= journal[entry.idx - 1].when)
    || current.length !== ordered.length || expectedTail.some((tag, offset) => journal[35 + offset]?.tag !== tag)) {
    throw new Error("Drizzle0035: unsupported source/journal order");
  }
}

export function aplicarDrizzle0035(index: Index, sources: ReadonlyMap<string, string>, journal: JournalEntry[]): Index {
  const sql = sources.get(PATCH_0035);
  if (!sql || createHash("sha256").update(sql).digest("hex") !== SOURCE_HASH)
    throw new Error("Drizzle0035: unsupported or missing patch source");
  verificarOrdenJournal(sources, journal);
  verificarFuentePosterior(sources);
  const result = new Map(index);
  for (const patch of patches) {
    const previous = index.get(patch.signature);
    const sameSource = previous && previous.migracion === patch.migration;
    if (!sameSource || huellaDefinicion(previous.definicion) !== patch.preimage) {
      throw new Error(`Drizzle0035: preimage changed for ${patch.signature}`);
    }
    const parts: string[] = JSON.parse(previous.definicion.cuerpo);
    const segments = parts[1]?.split(normalizeSql(patch.old));
    if (parts.length !== 3 || segments.length - 1 !== patch.occurrences) {
      throw new Error(`Drizzle0035: unexpected replacement count for ${patch.signature}`);
    }
    // SQL replace changes every occurrence. All declaration attributes remain.
    parts[1] = segments.join(normalizeSql(patch.next));
    result.set(patch.signature, { migracion: `drizzle/migrations/${PATCH_0035}`,
      definicion: { ...previous.definicion, cuerpo: JSON.stringify(parts) } });
  }
  return result;
}
