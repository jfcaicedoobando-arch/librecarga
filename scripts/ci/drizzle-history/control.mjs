/** Read-only verification/listing of test-only history; never connects to a DB. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const DIR = 'scripts/ci/drizzle-history';
const COMMIT = 'ec96cf2e4bbb4443be463f1496da0189df2d1bef';
const ARCHIVE = `archive/${COMMIT}`;
const AUTHORITY_PREIMAGES = 'preconditions/authority-0092-0094.sql';
const AUTHORITY_PREIMAGES_SHA256 = 'f44cca1dbe2e9fecb0202920c3a95f9061a58155fb424957a2bed354e54b23f5';
// Explicit historical order: the archived idx 22 predates the current idx 22.
export const HISTORY = [
  { file: '0021_refacturar_proforma_rpc.sql', sha256: '8f5c299f5c593fe398e620056d8a2971a9f9ed4e90940310df173023fa9572e5', eligibleName: '20261026184800_replay_refacturar_proforma_rpc.sql' },
  { file: `${ARCHIVE}/0022_refacturar_proforma_abre_edicion.sql`, sha256: '8b4272fdc0abdbbbedac41c46e28694f611a59c240e0509bdf02ec2f8b9446fa' },
  { file: '0022_cotizacion_comercial.sql', sha256: '5cc034df0035d1f9b1722aa9bfad12ff68965bde22273500f55903bf9b60ed38', eligibleName: '20261026184900_replay_cotizacion_comercial.sql' },
  { file: '0023_margen_minimo_utilidad_rpc.sql', sha256: 'b106eb27b920f2d34825e9141a46d2ed51943c4ccad69cca8c2f970d2348c86a', eligibleName: '20261026185000_replay_margen_minimo_utilidad_rpc.sql' },
  // Current 0026–0048 follow the earlier isolated sources in journal order.
  { file: '0026_comisiones_recalcular_al_asignar_vendedora.sql', sha256: '5076f939bde9c6fe4bd2798f5690c8163c636165ec9ced561af170bb986f5e03', eligibleName: '20261106000000_replay_comisiones_recalcular_al_asignar_vendedora.sql' },
  { file: '0027_clientes_tipo_cliente.sql', sha256: '5a325b83b2365e11ceb2d0ce3c5796a645b6ae4e991752b0b782d6c589b13be4', eligibleName: '20261106010000_replay_clientes_tipo_cliente.sql' },
  { file: '0028_pricing_tipo_operacion_sector.sql', sha256: 'ea21108f86701bccffa72615886df94d9538825a37d938cda5e2b496186f5eb0', eligibleName: '20261106020000_replay_pricing_tipo_operacion_sector.sql' },
  { file: '0029_cotizacion_handover.sql', sha256: '05945750400de4633ecfc21823d1d8989feda8385645d0e8130240d9d7a7757c', eligibleName: '20261106030000_replay_cotizacion_handover.sql' },
  { file: '0030_pricing_reglas_plazos.sql', sha256: '4a8714a7515e5a7074f173be388f9e88f12f147b0109237dfd956d5a61123271', eligibleName: '20261106040000_replay_pricing_reglas_plazos.sql' },
  { file: '0031_cotizacion_autorizacion.sql', sha256: 'a816f3bf9741eb94f98ab36ea6e5f6cc882ac4e5ffb4228d49fb8bd2a1e191be', eligibleName: '20261106050000_replay_cotizacion_autorizacion.sql' },
  { file: '0032_cliente_especial_sin_autorizacion.sql', sha256: '4fc32a90805b39d55b133317177931ce5613154b475fd9ef7e916708ca6e8a35', eligibleName: '20261106060000_replay_cliente_especial_sin_autorizacion.sql' },
  { file: '0033_handover_embarque_al_aceptar.sql', sha256: 'f0dc291eb349afcc3a3c770d19e3717b56b528e02010680375eab599fd0bfb59', eligibleName: '20261106070000_replay_handover_embarque_al_aceptar.sql' },
  { file: '0034_prospecto_solo_borrador.sql', sha256: 'b4daeecf283e43b5e85ab0fc1dec0f1c322c4a0150549c5d4bbb23b48210e0b5', eligibleName: '20261106080000_replay_prospecto_solo_borrador.sql' },
  // Forward fix after 0029's table and the complete immutable history.
  { file: '0035_cotizacion_aceptada_hasta_confirmar_embarque.sql', sha256: '9565c53c94e45d33bdf96242937dbaa0036dd7b122f0b7018739b0fe5128c277', eligibleName: '20261106090000_replay_cotizacion_aceptada_hasta_confirmar_embarque.sql' },
  { file: '0036_cotizacion_handover_tenant_scope.sql', sha256: 'a72308bf9b13502051fa0b212c43c81a4a69589cd5dc4ac0bec249f805c5ce1a', eligibleName: '20261106100000_cotizacion_handover_tenant_scope.sql' },
  { file: '0037_cotizacion_especial_trigger_permissions.sql', sha256: 'e398f843fa18c56f4cfd222d6329c24c3e259c406b817dbac2d7bab5fbb62eb0', eligibleName: '20261106110000_cotizacion_especial_trigger_permissions.sql' },
  { file: '0038_coordinador_fijo_por_cliente.sql', sha256: '6df25cd241868aea34f5d245db90ddc7de931b0fcce5268795eaf22706802c93', eligibleName: '20261106120000_coordinador_fijo_por_cliente.sql' },
  { file: '0039_cotizacion_margen_moneda_homogenea.sql', sha256: '4d20a86450c946c2d73845dbf41ff93d4fb93490243f8967737d1165bd163f79', eligibleName: '20261106130000_cotizacion_margen_moneda_homogenea.sql' },
  { file: '0040_coordinador_permission_boundary.sql', sha256: 'b50b05b0f00dad9cac4ad6257ef8fa7676eca1a51e686513947e53425723fa6a', eligibleName: '20261106140000_coordinador_permission_boundary.sql' },
  { file: '0041_prospecto_housekeeping_historicos.sql', sha256: '4bc3ec9e2f34c10bd7091e8f1b9eb5e3458dce2b3f6d7664d8eec129fd27fd53', eligibleName: '20261108174500_prospecto_housekeeping_historicos.sql' },
  // Forward fixes 2026-11-08: legacy changes that never reached production.
  { file: '0042_periodo_cerrado_campos_derivados.sql', sha256: 'f342ee211925de673df88f4bcc6343e0ca0a33c2cab34659fe0972b49d929d65', eligibleName: '20261108190000_periodo_cerrado_campos_derivados.sql' },
  { file: '0043_bitacora_no_falsificable.sql', sha256: '54de7ba7ff1cee2d1850a3db1557e991780b963351e0724d5729549eea8964ac', eligibleName: '20261108191000_bitacora_no_falsificable.sql' },
  { file: '0044_efe_xml_hash_unico_vivo.sql', sha256: 'c8b73a21472318ffffaa5a9dcb7d5ce5160d80bee15668c82962c0b8d5bbe44f', eligibleName: '20261108192000_efe_xml_hash_unico_vivo.sql' },
  { file: '0045_provision_owner_sin_membresia.sql', sha256: 'bd14472b11d4009f5439daf045e3703d0fe3910cb73dce650c160956e62c23b6', eligibleName: '20261108193000_provision_owner_sin_membresia.sql' },
  { file: '0046_cerrar_funciones_internas_abiertas.sql', sha256: 'fbb3f321e91f0ffb29098ff38e16c9ac0424d1f7c21ed9a5e97950e015d15001', eligibleName: '20261108194000_cerrar_funciones_internas_abiertas.sql' },
  { file: '0047_rls_auth_uid_initplan_backport.sql', sha256: '49f067b89ca5bdbc31299d621e05279639862799d0892d71cbce3cb8ea09d22a', eligibleName: '20261108195000_rls_auth_uid_initplan_backport.sql' },
  { file: '0048_limpieza_indices_duplicados.sql', sha256: '9e135244f1f96d2b03e2abc35c3deb1efa3d44f3ee85162f52cf16eecfba7645', eligibleName: '20261108200000_limpieza_indices_duplicados.sql' },
  { file: '0049_liquidaciones_lectura_finanzas_gerentes.sql', sha256: '7ba8e14da36f37a6559f05cf427a7d1e1e9dc495fed332b9f387f75c5d589d64', eligibleName: '20261108201000_liquidaciones_lectura_finanzas_gerentes.sql' },
  { file: '0050_registrar_evento_tracking_embarque.sql', sha256: 'da871c7f6eb9dfd3811302783470944a3c397167b09341efd7d617bb33db6753', eligibleName: '20261111044000_registrar_evento_tracking_embarque.sql' },
  { file: '0051_procesamiento_facturapi_webhook.sql', sha256: '0dd5e001a5a86dbb87e8f5c200fe2226ae2b948aebcc23ec9e795365de64e938', eligibleName: '20261111045200_procesamiento_facturapi_webhook.sql' },
  { file: '0052_envios_proforma_recuperables.sql', sha256: '872fa26220264cf26cf2a85c0ae41b274e9361979540d76a8656502b0700faba', eligibleName: '20261111053500_envios_proforma_recuperables.sql' },
  { file: '0053_provision_membresia_atomica.sql', sha256: '4b519d836748bf04174aae1353f1ab160996904ff6d180b001e587c4b492231e', eligibleName: '20261111054500_provision_membresia_atomica.sql' },
  { file: '0054_conteos_sidebar.sql', sha256: '3a3ffebc64c70e50b1619e24a2b7746975ff677477360d5b9fffe2ddee0ce1f8', eligibleName: '20261111153000_conteos_sidebar.sql' },
  { file: '0055_embarques_paginacion_filtros.sql', sha256: '5cfc15700522c72741948cd7de594b9e573a1d0dbbd30a43cb67411be62ba9d1', eligibleName: '20261111160000_embarques_paginacion_filtros.sql' },
  { file: '0056_facturacion_bandejas_ligeras.sql', sha256: '454907329cdf6a2b40f3937ebc9b0b3980af07bb1c9326e88e39d7d5493bad62', eligibleName: '20261111162000_facturacion_bandejas_ligeras.sql' },
  // Reviewed literal sources 0057–0064, used only in disposable CI replay.
  { file: '0057_pricing_vinculo_huella_rls_initplan.sql', sha256: '418eb056e2e30a488be88bf711259f462216fd1f16cb29feb1392237d5e5a7fd', eligibleName: '20261114000000_replay_pricing_vinculo_huella_rls_initplan.sql' },
  { file: '0058_pricing_faltantes_texto.sql', sha256: '3b0196cb6c7c9bcfd88a6b0622e90db76a17bcf36a0e8100313c3f6a69739686', eligibleName: '20261114010000_replay_pricing_faltantes_texto.sql' },
  { file: '0059_broker_rol.sql', sha256: 'd80bad1a5b76ba0e876b8b7c4622d2a26f7eda8bb3ea663b1d494f1cff86762c', eligibleName: '20261114020000_replay_broker_rol.sql' },
  { file: '0060_brokers_fase1.sql', sha256: 'fcf2fcc01c4c71d80224d962976f784bc682489b1a1531dee93834f1a4091084', eligibleName: '20261114030000_replay_brokers_fase1.sql' },
  { file: '0061_broker_fuente_lead.sql', sha256: 'f1fbf03a094b69149fc3d14286a3b7ecb2f7be64c718fbd1691a0109ffd2c60f', eligibleName: '20261114040000_replay_broker_fuente_lead.sql' },
  { file: '0062_brokers_fase2.sql', sha256: '057122277de7e92edcfcad6c67511f384207b9769b9275fb999af88a66807e84', eligibleName: '20261114050000_replay_brokers_fase2.sql' },
  { file: '0063_brokers_fase2_lecturas.sql', sha256: '8a8df55a3159251618bb2e6b2c82769827e959b7b7d06015f70b47c0eca9e1a7', eligibleName: '20261114060000_replay_brokers_fase2_lecturas.sql' },
  { file: '0064_brokers_fase3_comisiones.sql', sha256: 'f4a4e3b36bdeb884554a340ed686bf1d9c746b8e851c6ce39e4a5aac2cdbcc51', eligibleName: '20261114070000_replay_brokers_fase3_comisiones.sql' },
  { file: '0065_brokers_tenant_scope.sql', sha256: '5b8a4cf0909e4df7c578bdd601a56cdb49bd8cc41738bc21e55081bd5e849b89', eligibleName: '20261114221500_brokers_tenant_scope.sql' },
  { file: '0066_facturas_filtros_globales.sql', sha256: 'ac331d449940dae8b2b2e80d1771e66d3c3d6157c9925080b18daa5c7fee4d2f', eligibleName: '20261115100000_facturas_filtros_globales.sql' },
  { file: '0067_broker_trigger_acl.sql', sha256: 'c1e04873d1bdb4a5d89fbb4837f6a0dcc33c07bb241b9d7963ba63e80aebdad9', eligibleName: '20261115110000_broker_trigger_acl.sql' },
  { file: '0068_perfil_fiscal_emisor.sql', sha256: 'b9ff6b1ea3bcfd3add4fe4829a4ff8f7731a8181181e8fd06a8acb5ade3c7cd1', eligibleName: '20261115120000_perfil_fiscal_emisor.sql' },
  { file: '0069_isr_resico_contrato.sql', sha256: '7975e33aa3d03aaaa4838aef8cf56aeb77472843aa67347f2d9b540358f83aae', eligibleName: '20261115130000_isr_resico_contrato.sql' },
  { file: '0070_factura_resico_totales_agrupados.sql', sha256: '04a26c4b1d084b4a98d7d41f5a71db0f15d6f30a34933e4c6b4c7899be3f956c', eligibleName: '20261115140000_factura_resico_totales_agrupados.sql' },
  { file: '0071_isr_resico_cotizacion_embarque.sql', sha256: '685e1ec8bc30f56771d8284089f37fa0a363df8d71a2b0d0da389f0411f14104', eligibleName: '20261115150000_isr_resico_cotizacion_embarque.sql' },
  { file: '0072_isr_resico_revision_embarque.sql', sha256: '5204233d11421deda09b914b71e746b2607e89ac5a849f00e0633e26b58a3871', eligibleName: '20261115160000_isr_resico_revision_embarque.sql' },
  { file: '0073_isr_resico_proforma_normal.sql', sha256: 'dd198ea737366b1a53d121c426b90603df582fc2c9f7334fff9a62682ad6ae8f', eligibleName: '20261115170000_isr_resico_proforma_normal.sql' },
  { file: '0074_isr_resico_consolidacion_proformas.sql', sha256: '331b1e84456ee357c4c67dc8c490762316d8ebb3ba2bb9f62031ac4c63e86fbd', eligibleName: '20261115180000_isr_resico_consolidacion_proformas.sql' },
  { file: '0075_isr_resico_conversion_proforma.sql', sha256: 'c9d7455fbc7373c50577ac5fb6e715d28467b4508c2effd4ecf75f93a9ae7b9e', eligibleName: '20261115190000_isr_resico_conversion_proforma.sql' },
  { file: '0076_isr_resico_factura_manual.sql', sha256: '3ac5dcd38f14c52fe11199a0791be62c6796d71f3defd133b5be8ea2de827c8b', eligibleName: '20261115200000_isr_resico_factura_manual.sql' },
  { file: '0077_isr_resico_intentos_timbrado.sql', sha256: 'b88e723859b4a9398edcf50f19c0b348b93f22d7d3a952f213dd7c872efcbd80', eligibleName: '20261115210000_isr_resico_intentos_timbrado.sql' },
  { file: '0078_isr_resico_recuperar_timbrado.sql', sha256: '8430edc3ef77b9b76072095a7ce1a4f8a87338291146a2ba7d376956bb3e9283', eligibleName: '20261115220000_isr_resico_recuperar_timbrado.sql' },
  { file: '0079_isr_resico_cobranza.sql', sha256: '1fc2d8d6ce3704a4523d8f71f287adedd931f6c4aceb85ace433d3d382461ef0', eligibleName: '20261115230000_isr_resico_cobranza.sql' },
  { file: '0080_isr_resico_timbrado_notas.sql', sha256: 'fe4f54521ba3e3d057e401cbf4608a5cc7d57e49cb040f1000940880c410e4d4', eligibleName: '20261116000000_isr_resico_timbrado_notas.sql' },
  { file: '0081_isr_resico_timbrado_rep.sql', sha256: '8d3027e3b135952bfd035470929b63f77ac82f07b719e17b22781f009a210a21', eligibleName: '20261116000100_isr_resico_timbrado_rep.sql' },
  { file: '0082_isr_resico_reemplazo.sql', sha256: 'af04b637e4ad3918e3ec0e4143c34bee3a4d902e1a039c91ebe017df9ef2f4fb', eligibleName: '20261116000200_isr_resico_reemplazo.sql' },
  { file: '0083_selected_security_internal_helpers_snapshot_writes.sql', sha256: '60296254ddc720ad9274b2b02159299456cb550121729dd4ca077c5332608f5d', eligibleName: '20261120010000_replay_selected_security_internal_helpers_snapshot_writes.sql' },
  { file: '0084_brokers_tabulador_comisiones.sql', sha256: '4398728bdeebc6531f5802ab90e36dd2979bd70c9f02ae85f537f262e14d5e48', eligibleName: '20261120010100_replay_brokers_tabulador_comisiones.sql' },
  { file: '0085_broker_alta_prospecto_propiedades_empresa.sql', sha256: '053f6b4451d3a09db4709689809b1ea79626a20549dea21fcc1b4b156a61aa38', eligibleName: '20261120010200_replay_broker_alta_prospecto_propiedades_empresa.sql' },
  { file: '0086_empresa_prospecto_externo.sql', sha256: '96941879ff2d3bc1a7e99c1fcd046a9309df757d54d5b7449ea85bd514e08e75', eligibleName: '20261120010300_replay_empresa_prospecto_externo.sql' },
  { file: '0087_oportunidad_vendedor_externo.sql', sha256: 'fc4517a9f841603d94f63e429a164cccdb569d1fd7332504432caa0f53f43bfe', eligibleName: '20261120010400_replay_oportunidad_vendedor_externo.sql' },
  { file: '0088_oportunidad_vendedor_externo_guard_null.sql', sha256: 'f32350bb0c10024ea0d01a1a44cf16a43b99f0affea43317810ff105b3584f32', eligibleName: '20261120010500_replay_oportunidad_vendedor_externo_guard_null.sql' },
  { file: '0089_brokers_comision_exclusiva_sin_kam.sql', sha256: '2144d011267284843d8ce8c9ea46896bed523d1346962fe981582397ed6916f3', eligibleName: '20261120010600_replay_brokers_comision_exclusiva_sin_kam.sql' },
  { file: '0090_lectores_membresias_y_libro_respetan_rls.sql', sha256: '70fc855d14638ef45bbf16cc61afb5538f51da01db6a1508b629cf03ac3cf59e', eligibleName: '20261120010700_replay_lectores_membresias_y_libro_respetan_rls.sql' },
  { file: '0091_demoras_y_pago_detalle_acceso_protegido.sql', sha256: '6cd632a9dee6233f43e4c5d606b560bfb7c172298ebac71306d096a0d586faf0', eligibleName: '20261120010800_replay_demoras_y_pago_detalle_acceso_protegido.sql' },
  { file: '0092_auxiliares_seleccionados_acceso_protegido.sql', sha256: 'ad83fb3851f436fa2d4469126b386010eb3afed6699a83d16aa0c612921a8c79', eligibleName: '20261120010900_replay_auxiliares_seleccionados_acceso_protegido.sql' },
  { file: '0093_actividad_embarque_bitacora_misma_organizacion.sql', sha256: 'd52a1a33ce842b6eb7887747df3922476235fe718a652d4977690c478e7a6fff', eligibleName: '20261120011000_replay_actividad_embarque_bitacora_misma_organizacion.sql' },
  { file: '0094_autoridad_local_avisos_seleccionados.sql', sha256: '54b2177cafedd41c05dfb255336480896eb7bb586362d3fd7d0930be4f3a271b', eligibleName: '20261120011100_replay_autoridad_local_avisos_seleccionados.sql' },
  { file: '0095_pricing_sla_horas_habiles.sql', sha256: '611bd54dbb6de477a293099f946d86bf94a5b1ff2fcab35d5bf73a319a951fc8', eligibleName: '20261123200000_replay_pricing_sla_horas_habiles.sql' },
  { file: '0096_pricing_submodalidad_incoterms_modo.sql', sha256: '804a63bcdce6e9aac0c126303d7fe14c7371be7189b68ca109b555fa247ad192', eligibleName: '20261123200100_replay_pricing_submodalidad_incoterms_modo.sql' },
  { file: '0097_pricing_plazos_por_modo.sql', sha256: '6320a8c282720b1ef4526c8f6bdee59f1b9e96a3e5d5db0ea799ab86fdb79d43', eligibleName: '20261123200200_replay_pricing_plazos_por_modo.sql' },
  { file: '0098_pricing_lcl_imo_modalidad_negocio.sql', sha256: 'edbf9d524ee7317c0def6cdddd6c57f865a653978e33aacb025596f5651c9bb7', eligibleName: '20261123200300_replay_pricing_lcl_imo_modalidad_negocio.sql' },
  { file: '0099_recargos_base_por_unidad_o_embarque.sql', sha256: '3ecec21d9118c5a056ba41b5fa3126984619d26706e1b2ab7ec0dabe712a4021', eligibleName: '20261123200400_replay_recargos_base_por_unidad_o_embarque.sql' },
  { file: '0100_tarifario_aereo_terrestre_base.sql', sha256: '6d3af90a1789af2154a484f7c4b11b5fc0973cddb3fbcf9e7dc6ff00433b478e', eligibleName: '20261123200500_replay_tarifario_aereo_terrestre_base.sql' },
  { file: '0101_tarifa_multimodo_moneda.sql', sha256: '543986869b63ec4fa25ec34426b808e73398fdf7233ae1dcf7b9df97205c02ef', eligibleName: '20261123200600_replay_tarifa_multimodo_moneda.sql' },
  { file: '0102_pricing_banderas_aereas.sql', sha256: '88d10454835d9bab3c0e5793ab33f3cc693bef33b15f70c5a96eb77563a317ff', eligibleName: '20261123200700_replay_pricing_banderas_aereas.sql' },
  { file: '0103_cotizacion_banderas_aereas.sql', sha256: 'a3c832d6f963f47d679f5ebd459567bb70f7317012cccdbefb5576953192e1bc', eligibleName: '20261123200800_replay_cotizacion_banderas_aereas.sql' },
  { file: '0104_costeo_tarifa_tramos_tenant_scope.sql', sha256: '81588859e3f96db447c1c4434b602dbbd9a8ffaac829e50fb9afd7621eeaf39c', eligibleName: '20261123200900_replay_costeo_tarifa_tramos_tenant_scope.sql' },
  { file: '0105_tarifa_aerea_escalas_reorden.sql', sha256: '5603a48d33b5f7f4e260b8b4d3c5b7294444a02c0790d310ed95fe909b27d0de', eligibleName: '20261123201000_replay_tarifa_aerea_escalas_reorden.sql' },
  { file: '0106_recargo_minimo_proveedor.sql', sha256: '7f171df29599c839bae60d23610e4d1960d877f93da9ded91db6bb7328fe6438', eligibleName: '20261123201100_replay_recargo_minimo_proveedor.sql' },
  { file: '0107_pricing_solicitud_terrestre.sql', sha256: '05e74bac735c09c4a9c37c25a2392bff0902d77db2ba49cf3903972cd6f03da3', eligibleName: '20261123201200_replay_pricing_solicitud_terrestre.sql' },
  { file: '0108_pricing_fase5_operacion.sql', sha256: '94ee8ac23a955fa078d9ce0b724e72a3456e13a008aff71eb2503a240ad62c31', eligibleName: '20261123201300_replay_pricing_fase5_operacion.sql' },
  { file: '0109_pricing_modos_tenant_scope.sql', sha256: '7931d640d25178d77af48ae1bbffcde9b34e34a1b7c4dd53399a89994882ffec', eligibleName: '20261123201400_replay_pricing_modos_tenant_scope.sql' },
  { file: '0110_pricing_msds_pdf_obligatoria.sql', sha256: '9ba1b18abea257c07bc4ac483686e5d3b83388197be83aecd096c1ed7cb3f851', eligibleName: '20261123201500_replay_pricing_msds_pdf_obligatoria.sql' },
  { file: '0111_pricing_fase6_recotizar_costo_real.sql', sha256: '646fc37d2b6428798cbeb98a2d70cfd3ce74f13918ca56717c0e24aa0eec9fe2', eligibleName: '20261123201600_replay_pricing_fase6_recotizar_costo_real.sql' },
  { file: '0112_pricing_recotizar_vigencia_columnas.sql', sha256: '8c2f7367c80ae13a0747c173c0005de23b890cc3305d072445615f1fc9b3095b', eligibleName: '20261123201700_replay_pricing_recotizar_vigencia_columnas.sql' },
  { file: '0113_pricing_motivo_perdida.sql', sha256: 'c0a04ba208d3e81a57df6bda6f4d10a4f56ebedc9126f30176949fb006bff261', eligibleName: '20261123201800_replay_pricing_motivo_perdida.sql' },
  { file: '0114_recargos_local_internacional.sql', sha256: '607db7123b62df949c0162ede35608a688ae0525b2d9fba1c37bb81b7397e850', eligibleName: '20261124200000_replay_recargos_local_internacional.sql' },
  { file: '0115_correcciones_auditoria_negocio.sql', sha256: '7d8e621253101972e0acca55f52d1459969bb50b3e69cbb99749590313bb65c9', eligibleName: '20261126222900_replay_correcciones_auditoria_negocio.sql' },
  { file: '0116_pricing_vinculo_repin_politicas.sql', sha256: '197429e356f262228762eb7148d69b91d64ed9689b9e67817163b33c8cc8cbe8', eligibleName: '20261127204631_replay_pricing_vinculo_repin_politicas.sql' },
  { file: '0117_ct071_omitir_egreso_conciliado.sql', sha256: 'e5446087622f73c236a5cfc1b428da294b8cb3c28a9e235e5d369cff89df7d77', eligibleName: '20261127220000_replay_ct071_omitir_egreso_conciliado.sql' },
  { file: '0118_ct071_confirmacion_tesorero.sql', sha256: 'b6f5ba0171bc53231ed49b5191a69e8bdea37c9f713d6ff8a22876e5a7baf858', eligibleName: '20261127230000_replay_ct071_confirmacion_tesorero.sql' },
  { file: '0119_cxp_alcance_aprobacion_edicion.sql', sha256: '16332a9972869e9d36d8a6209a6455e29530a47f3b1fdb8047b9a9a02d9cab0d', eligibleName: '20261128000000_replay_cxp_alcance_aprobacion_edicion.sql' },
  { file: '0120_co068_fecha_efectiva_entrega.sql', sha256: '662cd4fe22e2d41870521807f600082014059f1dc05be2b2acaed3b3dc68218f', eligibleName: '20261128010000_replay_co068_fecha_efectiva_entrega.sql' },
  { file: '0121_or041_cartera_cxc_al_corte.sql', sha256: '843a338b8b2f9b7126345fb4a767b9d7ac9d90569a870b5e802c7ddf6069375a', eligibleName: '20261128020000_replay_or041_cartera_cxc_al_corte.sql' },
  { file: '0122_arquitectura_captura_conciliacion_portal.sql', sha256: '38d4de2834de77503813f6adfdf957e59bfa671007f5d0e045fd0426c038a611', eligibleName: '20261128030000_replay_arquitectura_captura_conciliacion_portal.sql' },
  { file: '0123_correcciones_auditoria_integral.sql', sha256: '93625e7ae03d6eb7bbbf804311037439fe04ccd16a269bda40751255b03c78bb', eligibleName: '20261128040000_replay_correcciones_auditoria_integral.sql' },
  { file: '0124_crm_vincular_adopta_moneda_oportunidad_vacia.sql', sha256: '84e652a4f72992e4e9017bb5470449a0eb87531ce16ff0935f3e0e3052aa5a37', eligibleName: '20261130223925_replay_crm_vincular_adopta_moneda_oportunidad_vacia.sql' },
  { file: '0125_conciliar_movimiento_pago_auth_error.sql', sha256: '0df7f335770c97c9532b81abb6cb82453ce844213ad628125c3094fb45848ae4', eligibleName: '20261202020000_replay_conciliar_movimiento_pago_auth_error.sql' },
  { file: '0126_conciliar_movimiento_pago_auth_error.sql', sha256: '0df7f335770c97c9532b81abb6cb82453ce844213ad628125c3094fb45848ae4', eligibleName: '20261202032312_replay_conciliar_movimiento_pago_auth_error_0126.sql' },
  { file: '0127_cxp_pago_bloqueo_sobregiro.sql', sha256: '7ca49552c01e44d9ac2ca35e37016f2477a0bfaa942d797f57e5ef82fcb76bc9', eligibleName: '20261202040000_replay_cxp_pago_bloqueo_sobregiro.sql' },
  { file: '0128_tarifa_cxp_reconciliacion.sql', sha256: '799900eb890c0e8c58a07fa334986c0d84732548816c7b2f018e674a988ea347', eligibleName: '20261202100000_replay_tarifa_cxp_reconciliacion.sql' },
  { file: '0129_demoras_autorizacion_admin.sql', sha256: '8e90497b267968833b5d3ca1fb458a8ce4db2484fc20295af12660dce126ce70', eligibleName: '20261203100000_replay_demoras_autorizacion_admin.sql' },
  { file: '0130_security_hardening_dic2026.sql', sha256: '0af47426baf21c4a5adb2de1ffe420f3398e3651312ab43a49c2c678a4ba150c', eligibleName: '20261203120000_replay_security_hardening_dic2026.sql' },
  { file: '0131_pago_proveedor_tc_finito.sql', sha256: '4caa28c39cb94f1d4e32a9f6a28b4662a7fce071dba36a76cbee3429611fdef6', eligibleName: '20261203150000_replay_pago_proveedor_tc_finito.sql' },
  { file: '0132_broker_helpers_service_role_only.sql', sha256: 'ff3c77fbf096c0d79c3c58675fc9e6ed71156a2bab233cbeba35bf7c5147acd5', eligibleName: '20261203160000_replay_broker_helpers_service_role_only.sql' },
  { file: '0133_close_exposed_secdef_rpcs.sql', sha256: '0f1b76a8c31576177a8875d5b748a683f1369dab7d6caa947c80918af1e7585b', eligibleName: '20261203170000_replay_close_exposed_secdef_rpcs.sql' },
  { file: '0134_close_remaining_secdef_rpcs.sql', sha256: 'bcc56d4893c63b55af329241e4ffbeafd80d6e3a450027a46e2a13598d83798c', eligibleName: '20261203180000_replay_close_remaining_secdef_rpcs.sql' },
  { file: '0135_pnl_y_demoras_consistencia.sql', sha256: '1d9d10b88cb92f35dd01718ea828c0bd446f31db06c4547f1e151f4fee1d9876', eligibleName: '20261204000000_replay_pnl_y_demoras_consistencia.sql' },
  { file: '0136_money_audit_rbac_y_consistencia.sql', sha256: 'ae6e7ffa8fc8fb00b09a6ee790c194410227eabb2f931d6f242fda31a66e8a99', eligibleName: '20261206000000_replay_money_audit_rbac_y_consistencia.sql' },
  { file: '0137_fix_0136_sql_guards.sql', sha256: 'eee233d1f8f9377eedcc024cb16432057f741ec8081d89ec840f0849e42da913', eligibleName: '20261206010000_replay_fix_0136_sql_guards.sql' },
  { file: '0138_pago_programado_reintento.sql', sha256: 'be93b04812e3550476d482709e977b36a4bc883e323399bdea9c3db606879f7b', eligibleName: '20261210000000_replay_pago_programado_reintento.sql' },
  { file: '0139_pricing_disponibilidad_vinculo_cliente.sql', sha256: '45da4d6d772bc31bc043265a4c7d4aca04e186c5d28c9ebb18cc24936c73a6cb', eligibleName: '20261210000100_replay_pricing_disponibilidad_vinculo_cliente.sql' },
  { file: '0140_cotizacion_prospecto_origen_pricing.sql', sha256: 'ffe7e861a54680320cc2409ce35fcd55c883f4d1de8c3b7195b55c37ecdf8d32', eligibleName: '20261210000200_replay_cotizacion_prospecto_origen_pricing.sql' },
  { file: '0141_demora_decision_revisada.sql', sha256: 'b3b9c6084c6a00f7a596c253255a0050841a945a31adc053a7e220ab88d57bd7', eligibleName: '20261210000300_replay_demora_decision_revisada.sql' },
  { file: '0142_demoras_preservar_decisiones.sql', sha256: '2895b10fcae72c766313fd3791206c6aa2f13945bc842b5858bb5cd9cc243c45', eligibleName: '20261210000400_replay_demoras_preservar_decisiones.sql' },
  { file: '0143_handover_reasignacion_revisada.sql', sha256: '20df6ecfa2a57183d2afe4d9639f2a5cb780e6adbaf569c651fa11259732dac3', eligibleName: '20261210000500_replay_handover_reasignacion_revisada.sql' },
  { file: '0144_saldo_cartera_cliente.sql', sha256: '004b49c018a3a2d0e11d8421459e8ee95ada31a899e2ec986e89e244fe0425f9', eligibleName: '20261210000600_replay_saldo_cartera_cliente.sql' },
  { file: '0145_umbrales_reconciliacion_atomicos.sql', sha256: 'c42eb9673a278c77c9b7af70f9ac8c24192b05c5567ef581b561b7442e5132e5', eligibleName: '20261210000700_replay_umbrales_reconciliacion_atomicos.sql' },
  { file: '0146_pago_programado_moneda_revisada.sql', sha256: 'fc8c2f7dc09ed4f6138ab301634691533fff5f3b75c4d09e2c6fefd8e286fb1b', eligibleName: '20261210000800_replay_pago_programado_moneda_revisada.sql' },
  { file: '0147_0138_pago_programado_reintento.sql', sha256: '1e8dd490037e3ce911844b656b96f86abb1bda91921d6bbd9419e6e0b9bc33a7', eligibleName: '20261210000900_replay_0138_pago_programado_reintento.sql' },
  { file: '0148_cotizacion_tarifa_futura_handover_programado.sql', sha256: 'd2585b79c575c43b25ab1e6af4cca0e0042d375224e8a20a731049f8d05d1648', eligibleName: '20261210001000_replay_cotizacion_tarifa_futura_handover_programado.sql' },
  { file: '0149_reevaluar_abonos_y_pagos_programados.sql', sha256: '937a4fd482e4c1e5852ae6b2069fecddc4c85abf37fdacfd5afb16a664607613', eligibleName: '20261210001100_replay_reevaluar_abonos_y_pagos_programados.sql' },
  { file: '0150_broker_paginacion_y_totales.sql', sha256: 'ecd236a675ba53219207a9904b8828915bfd7eddf320b279b42c0f668138d828', eligibleName: '20261210001200_replay_broker_paginacion_y_totales.sql' },
  { file: '0151_pricing_fcl_y_peso_validado.sql', sha256: '52fa3c213ea7eabf20f15e8346d1ddada3131067b99998871a27fa5d45ba71d6', eligibleName: '20261210001300_replay_pricing_fcl_y_peso_validado.sql' },
  { file: '0152_comprobacion_journal.sql', sha256: 'b62fc1202cee4ab10201016a1a23dc60a5c698052ea7e8b0899bb63587648379', eligibleName: '20261210001400_replay_comprobacion_journal.sql' },
  { file: '0153_correcciones_auditoria_116.sql', sha256: '27fa30fd9027020c49bb26f9275b4fb96aadc61cd2192c85672292229d910d46', eligibleName: '20261210001500_replay_correcciones_auditoria_116.sql' },
  { file: '0154_proveedor_agente_y_reglas_auditoria.sql', sha256: '7ef9e28d5fd99ccbec7ba68bc17cddd1f9f12b376b59c4b8999c9acc16fd1a29', eligibleName: '20261210001600_replay_proveedor_agente_y_reglas_auditoria.sql' },
  { file: '0155_correcciones_auditoria_38.sql', sha256: 'bb0d0c39fe075c72062cda6db410cdbcd8650620a90c556895e20fbc1792d61a', eligibleName: '20261212000000_replay_correcciones_auditoria_38.sql' },
  { file: '0156_credito_saldo_redondeo_centavos.sql', sha256: 'b7c19867c48df37573c725a699646f22c7ffd14bd6792de26131283da0dbfcde', eligibleName: '20261214151449_replay_credito_saldo_redondeo_centavos.sql' },
  { file: '0157_librepaq_integracion.sql', sha256: '43e7e139a04bbfaf7d877c7c270f10fbe2ff44467b1e3af1a1fe34e4ae99fc1d', eligibleName: '20261214152000_replay_librepaq_integracion.sql' },
  { file: '0158_librepaq_fuentes.sql', sha256: '8ad9f1cc82dceb1104fadc70f8e78ce87d7f212a05f2be600895754acb9bd4b2', eligibleName: '20261214153000_replay_librepaq_fuentes.sql' },
  { file: '0159_librepaq_pdf_extranjero.sql', sha256: '0c62ff259db413d08f2e6e922b5a2ea99c9efe98645a341db1202481a22057a8', eligibleName: '20261214154000_replay_librepaq_pdf_extranjero.sql' },
  { file: '0160_librepaq_redondeo_documento.sql', sha256: '7f0631912e4697c1cd2fdc4565b58a324f5dfe79bf89999a63f9d153d2df6448', eligibleName: '20261214155000_replay_librepaq_redondeo_documento.sql' },
  { file: '0161_librepaq_baja_fiscal.sql', sha256: '705345873a9c7c0e2c3a4eb1268ec121e6046dd61cffd3579d5aa8bcc1c0d850', eligibleName: '20261214160000_replay_librepaq_baja_fiscal.sql' },
  { file: '0162_librepaq_apertura.sql', sha256: '712fa004b37ea1d02811ebe923c0ec2624159a0f59de01a6e4514cfd290b172f', eligibleName: '20261214161000_replay_librepaq_apertura.sql' },
  { file: '0163_librepaq_parciales.sql', sha256: 'e435f0db37ec78f78db8419407c1c8c2f204990bb33bdf9d4c3b590aa6e87487', eligibleName: '20261214162000_replay_librepaq_parciales.sql' },
  { file: '0164_librepaq_rep_lote.sql', sha256: '58103f174c50adb728e3d6a643202546c42f8cc72f06c9313f03fa3868a3d579', eligibleName: '20261214163000_replay_librepaq_rep_lote.sql' },
  { file: '0165_librepaq_ajustes_y_reproceso.sql', sha256: '842c1b790a1b6e045578577304b5cc8f21d33330161cb46b9e30a977601a707e', eligibleName: '20261214164000_replay_librepaq_ajustes_y_reproceso.sql' },
  { file: '0166_librepaq_terceros.sql', sha256: '466e971554859bd8acec11bdbe775ea4a6752bfb2e9e6c545b2a51b44c35eabd', eligibleName: '20261214165000_replay_librepaq_terceros.sql' },
  { file: '0167_librepaq_valuacion_pagos.sql', sha256: '42b5898e944ee9bc95dbc379651a0acd4e4e863a32abbcc98d64df8e0418e0fa', eligibleName: '20261214170000_replay_librepaq_valuacion_pagos.sql' },
  { file: '0168_librepaq_fechas.sql', sha256: '15522c281df44c53824a7aa8cf51882c327d98a280a696dd920497c515e31bba', eligibleName: '20261214171000_replay_librepaq_fechas.sql' },
  { file: '0169_librepaq_liquidaciones.sql', sha256: 'e00213b75a6ef5268c30d303692c08ff56a3124395b26b7bc46b7efdacaa322e', eligibleName: '20261214172000_replay_librepaq_liquidaciones.sql' },
  { file: '0170_librepaq_origen_fechas_y_divisas.sql', sha256: 'cdbf2de5cda1a63203c6fefd5382ea4ec111e6f2b5c9fa6054508bc18e180a5a', eligibleName: '20261214173000_replay_librepaq_origen_fechas_y_divisas.sql' },
  { file: '0171_librepaq_centavo_anticipo.sql', sha256: '32fd13f3fc05df390d0d8912c8c3635f461f4213a3b9c0f84633d68d4bbbb101', eligibleName: '20261214174000_replay_librepaq_centavo_anticipo.sql' },
  { file: '0172_librepaq_integridad_contable.sql', sha256: '467fec088e9acf37698fdddd737dcf0fb9566f4b96a8d703d7a06e7cc7a5ed61', eligibleName: '20261214175000_replay_librepaq_integridad_contable.sql' },
  { file: '0173_librepaq_recuperacion.sql', sha256: '82ed1a204386b001a3926290ff971131485f41fc05fb90f20dcdc453b4e7824c', eligibleName: '20261214180000_replay_librepaq_recuperacion.sql' },
  { file: '0174_librepaq_bancos_sin_saldo.sql', sha256: '07e6f6dc29c3c47a3a5f65a5ec61e40576b114b6788f639100970ea808f6d558', eligibleName: '20261214181000_replay_librepaq_bancos_sin_saldo.sql' },
  { file: '0175_librepaq_relectura.sql', sha256: '0aaf3ac1f2786b4422b4deb1059479d70b3c3b15b47f883e79dae1e4e1437aea', eligibleName: '20261214182000_replay_librepaq_relectura.sql' },
  { file: '0176_librepaq_administracion.sql', sha256: '600b3e3015eeb818ce4b22b953dcd6b60df834713a25a6a9f05cf70edfd84639', eligibleName: '20261214183000_replay_librepaq_administracion.sql' },
  { file: '0177_librepaq_pendientes_cierre.sql', sha256: '35af65dd9474ca663ff386fcb376d184c667ebda42fe6899f39eb095e739dab6', eligibleName: '20261214184000_replay_librepaq_pendientes_cierre.sql' },
  { file: '0178_duplicar_cotizacion_folio_prospecto.sql', sha256: '74aec3ec5ed46f112311c0a9947f7675e5f0a9e790bb619f8ba34b956653aee7', eligibleName: '20261214203116_replay_duplicar_cotizacion_folio_prospecto.sql' },
  { file: '0179_cotizacion_tc_embarque.sql', sha256: 'cd5ddc6f2e81994a281d578871eabfe2b7c9a44e39cf4f6b0dbdf7b039ad98b6', eligibleName: '20261215003000_replay_cotizacion_tc_embarque.sql' },
  { file: '0180_librepaq_ampliar_corte.sql', sha256: '1527b4d186ff504e5a6fa3faddf5937e0679f2936178f5fd1ff6f414b457bf63', eligibleName: '20261215010000_replay_librepaq_ampliar_corte.sql' },
  { file: '0181_librepaq_semilla_idempotente.sql', sha256: 'b0c3a911cc83fd8a4ca7642e0926808429061c18724d5c626822ff7cb3d50958', eligibleName: '20261215011000_replay_librepaq_semilla_idempotente.sql' },
  { file: '0182_auditoria_cxc.sql', sha256: 'bbd61aef267b1ec30fa6eb9488d6c4a670d2bfd4e585bc72893a077783cacca0', eligibleName: '20261215020000_replay_auditoria_cxc.sql' },
  { file: '0183_auditoria_operaciones.sql', sha256: '2223970536ca1623d891845fa5cc6dfd6a8555f8e7a7dbd36fbb9fc326390efe', eligibleName: '20261215030000_replay_auditoria_operaciones.sql' },
  { file: '0184_auditoria_comercial.sql', sha256: 'af4f6ae8e1d281c5a15bd6a64ac4a85770811cea791b65c4c4705865443b9209', eligibleName: '20261215040000_replay_auditoria_comercial.sql' },
  { file: '0185_auditoria_tesoreria.sql', sha256: '2f3ce9d80a4d64119efa161b54e261fe423c6c035e7b72f7a18920dbd1484c20', eligibleName: '20261215050000_replay_auditoria_tesoreria.sql' },
  { file: '0186_almacenaje_modo_operacion.sql', sha256: '5dce1fbd62bdae99d9fef28880f09b10dbd826364edd6fa1ec18db56c361baac', eligibleName: '20261218172220_replay_almacenaje_modo_operacion.sql' },
  { file: '0187_almacenaje_pricing_y_servicios.sql', sha256: 'a6c287aeecb9cd21c41531df00ec1b801bbe30b3f28f6ad58a6b8ce6e6c94382', eligibleName: '20261218172529_replay_almacenaje_pricing_y_servicios.sql' },
  { file: '0188_almacenaje_operacion_y_portal.sql', sha256: '0a965636dec9166b75124190074f44ae95ee1c882e61435631af24693940d798', eligibleName: '20261218172746_replay_almacenaje_operacion_y_portal.sql' },
  { file: '0189_almacenaje_crear_tarifa.sql', sha256: '6a9e2a6edf0013339d6022e587961765eab929a37fb7859f97911516ff406f9a', eligibleName: '20261218172859_replay_almacenaje_crear_tarifa.sql' },
  { file: '0190_almacenaje_validar_solicitud_pricing.sql', sha256: '84628591e7fa622cb990be95ec2e89f295ac11ae5d37a7880664bb14828ba135', eligibleName: '20261218172923_replay_almacenaje_validar_solicitud_pricing.sql' },
  { file: '0191_almacenaje_responder_pricing.sql', sha256: 'a486fb278ee58de652f3f15f98bf0bfd9f89fc23a640555bdf45e4b7aa010509', eligibleName: '20261218172947_replay_almacenaje_responder_pricing.sql' },
  { file: '0192_almacenaje_calculo_y_cierre.sql', sha256: '1aa73779273987e8ed5de3378da751376e9a0abf9d82d6430e452f9301bfe110', eligibleName: '20261218173028_replay_almacenaje_calculo_y_cierre.sql' },
  { file: '0193_almacenaje_lectura_portal.sql', sha256: 'ff093f1b2f91c8cae356fba9e2a43584d2ce82d0d0cca5a40060104c9ba0e6ee', eligibleName: '20261218173043_replay_almacenaje_lectura_portal.sql' },
  { file: '0194_almacenaje_movimientos_y_salidas.sql', sha256: 'e5526583e8c3466356e506fbe442acd7dfcb86826375b6e5f9c541d4d9dcb367', eligibleName: '20261218173123_replay_almacenaje_movimientos_y_salidas.sql' },
  { file: '0195_almacenaje_vincular_agente_proveedor.sql', sha256: 'd9f495286ea69314ab7c8fe55a71d81d5d0cd62f9028da4060afdfed9a73fc85', eligibleName: '20261218173502_replay_almacenaje_vincular_agente_proveedor.sql' },
  { file: '0196_almacenaje_agente_obligatorio.sql', sha256: '2a0072cbf57d5381df32f527c5adbfd11501d6f42e8cbfb4f8c26511776a8cf9', eligibleName: '20261218173519_replay_almacenaje_agente_obligatorio.sql' },
  { file: '0197_almacenaje_confirmacion_conceptos_iva.sql', sha256: 'b88b7803191a2e19a783976e53cd54a68e5ea484cc5bca0af147ff88974b3670', eligibleName: '20261218180155_replay_almacenaje_confirmacion_conceptos_iva.sql' },
  { file: '0198_almacenaje_conversion_embarque_ubicacion.sql', sha256: '34481ed89d85095be47fd564adfc93a29b5e19bca340845496f499316b65216b', eligibleName: '20261218180438_replay_almacenaje_conversion_embarque_ubicacion.sql' },
  { file: '0199_almacenaje_tenant_scope.sql', sha256: '43bd796bc199e15f57b55ff1a31ba80bf611ad16661cd3a357be501f8f8b7693', eligibleName: '20261218200215_replay_almacenaje_tenant_scope.sql' },
  { file: '0200_almacenaje_cargos_y_conciliacion.sql', sha256: '23819d955dbd70e5636c94d260faefd7499a99044f47a472bade87a9e05046aa', eligibleName: '20261219002500_replay_almacenaje_cargos_y_conciliacion.sql' },
  { file: '0201_comprobacion_aplicacion_0200.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261219015142_replay_comprobacion_aplicacion_0200.sql' },
  { file: '0202_auditoria_almacenaje_y_demoras.sql', sha256: '417aa33f71aa37ed791f4e8ad978be62066fe9359ccb4c223437bcc0d9ff25fc', eligibleName: '20261219075000_replay_auditoria_almacenaje_y_demoras.sql' },
  { file: '0203_comprobacion_aplicacion_0202.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261219091839_replay_comprobacion_aplicacion_0202.sql' },
  { file: '0204_auditoria_r2_seguridad_y_operacion.sql', sha256: '9d0538ab5570920095933b2fd5c62f3bb602d251a1e32cfef32a65200fdfd622', eligibleName: '20261219180432_replay_auditoria_r2_seguridad_y_operacion.sql' },
  { file: '0205_comprobacion_aplicacion_0204.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261219193752_replay_comprobacion_aplicacion_0204.sql' },
  { file: '0206_auditoria_r3_seguridad_rls_y_operacion.sql', sha256: '63820e95c2d16c36a3c841adb9ded0a2e6b19a1925d48f6c4391645662ebf466', eligibleName: '20261220005500_replay_auditoria_r3_seguridad_rls_y_operacion.sql' },
  { file: '0207_comprobacion_aplicacion_0206.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261220022219_replay_comprobacion_aplicacion_0206.sql' },
  { file: '0208_librepaq_historicos_por_mes.sql', sha256: '4b24aeeaaacb8a80ca513bb2a1d8585ee9c59e58c946549562c5fe348789d045', eligibleName: '20261220210357_replay_librepaq_historicos_por_mes.sql' },
  { file: '0209_librepaq_paridad_de_tesoreria.sql', sha256: '78d501c9f9faf398e5a9f717af0b20d8364965fa0de5505d6f3cd6ddc4ddf4cf', eligibleName: '20261220220817_replay_librepaq_paridad_de_tesoreria.sql' },
  { file: '0210_librepaq_soporte_devengos.sql', sha256: '753e776ac5115c04ce89500dbc9068fe743ea8360ff3105130265dc2a22b3ae4', eligibleName: '20261220232600_replay_librepaq_soporte_devengos.sql' },
  { file: '0211_librepaq_diagnostico_origen.sql', sha256: '90e42b0f18bd6d0c432b20264fcbbf54bfdf0c0e8619a633ded439634207b242', eligibleName: '20261221014500_replay_librepaq_diagnostico_origen.sql' },
  { file: '0212_librepaq_excepciones.sql', sha256: 'a17a88ffa95dcacbccdbc3af3e5dbe92a0bbacce5f08fde1215a5e26fcadaa38', eligibleName: '20261221040000_replay_librepaq_excepciones.sql' },
  { file: '0213_librepaq_cierre_mensual.sql', sha256: '60672090028c12cba37ffc712e3d1ccd9ae75503ea97fb3c4a8b6af725229945', eligibleName: '20261221044500_replay_librepaq_cierre_mensual.sql' },
  { file: '0214_sustitucion_cfdi_proforma.sql', sha256: '0c6ae808484767cf300015e8c9103619c1896318472ac1f71917ba3914ee907d', eligibleName: '20261221174500_replay_sustitucion_cfdi_proforma.sql' },
  { file: '0215_sustitucion_cobros_proforma.sql', sha256: '1f7deaabc443d8c0c2a086dda1fc1d17a3359b080bf036a51acea7edb01ac4cf', eligibleName: '20261221180000_replay_sustitucion_cobros_proforma.sql' },
  { file: '0216_comprobacion_aplicacion_0208_0215.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261221221630_replay_comprobacion_aplicacion_0208_0215.sql' },
  { file: '0217_evidencia_bancaria.sql', sha256: '83a4e7f3637a6fb4ff7949e1efd20372d936eebaa3ab5aca7c01a37230bcb6a0', eligibleName: '20261222153000_replay_evidencia_bancaria.sql' },
  { file: '0218_comprobacion_aplicacion_0217.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261222190206_replay_comprobacion_aplicacion_0217.sql' },
  { file: '0219_estados_pdf.sql', sha256: 'cf103d83b75763f309b9d160e53a5aaf062ca6f56fe01b954a83ef14fb600b42', eligibleName: '20261222220000_replay_estados_pdf.sql' },
  { file: '0220_mcp_solicitudes.sql', sha256: 'd2e26f0261980c9ba1cf143b1f2d12fb9adfd8deb549d0bb943721e1e32852f2', eligibleName: '20261222220100_replay_mcp_solicitudes.sql' },
  { file: '0221_conciliacion_operativa.sql', sha256: '56d1166d25e5831d4526e72da4f5b4f9c8d7e2489746ae872cbf2e1c8112a027', eligibleName: '20261222220200_replay_conciliacion_operativa.sql' },
  { file: '0222_invoice_cobertura.sql', sha256: '58f330c1de22a278cfa87ce51d966447e23ee2ba90b78a8ed30cea3b57bd6d8c', eligibleName: '20261222220300_replay_invoice_cobertura.sql' },
  { file: '0223_terminacion_servicio.sql', sha256: '1c8c5d8a19a67d26e1ff0ac1c361bde6534d58de924836ae9fb9473e2e8300bd', eligibleName: '20261222220400_replay_terminacion_servicio.sql' },
  { file: '0224_alerta_pausa_bancaria.sql', sha256: '3748d2825a77aeaa891366f4eef615cc5a7c69b9abce05e7af58b6ce022d5ba2', eligibleName: '20261222220500_replay_alerta_pausa_bancaria.sql' },
  { file: '0225_librepaq_pulso.sql', sha256: 'f1c4de389e8bf02416bd36a2441d9ecb50fbc93cf009c44c7f4aba459d18b58a', eligibleName: '20261222220600_replay_librepaq_pulso.sql' },
  { file: '0226_comprobacion_aplicacion_0219_0225.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261223013340_replay_comprobacion_aplicacion_0219_0225.sql' },
  { file: '0227_cortes_bancarios.sql', sha256: '35aa658fc0b87b9b0a01494bbcf115693fe21d8de389363128846e57e3f0d338', eligibleName: '20261223040000_replay_cortes_bancarios.sql' },
  { file: '0228_cuenta_de_cobro.sql', sha256: '1011bea9b5310414bdc3ee59b4559177db5e64abc72d26b09420241c03e63644', eligibleName: '20261223040100_replay_cuenta_de_cobro.sql' },
  { file: '0229_correccion_pago_proveedor.sql', sha256: 'c4a780a872b9694d516825800960b0b2820eeec119c959b8dd67da3574b6a6d3', eligibleName: '20261223040200_replay_correccion_pago_proveedor.sql' },
  { file: '0230_comprobacion_aplicacion_0227_0229.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261223152533_replay_comprobacion_aplicacion_0227_0229.sql' },
  { file: '0231_cotejo_pdf_servidor.sql', sha256: '7bbb43a4d430f17a20bdb09f7e403beee0e441b7ce72b5d2dbe73031f693f932', eligibleName: '20261223190000_replay_cotejo_pdf_servidor.sql' },
  { file: '0232_comprobacion_aplicacion_0231.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261224063020_replay_comprobacion_aplicacion_0231.sql' },
  { file: '0233_mcp_consulta_bancaria.sql', sha256: 'cee2b5777e970dc4d11023e8892d324385695f4889260caad8accd8331b6878a', eligibleName: '20261224095000_replay_mcp_consulta_bancaria.sql' },
  { file: '0234_mcp_oauth.sql', sha256: 'f79d2cc8afdd12f5016ab39da3e729bfa6cccbbc66909e79f00de42885a885c2', eligibleName: '20261224120000_replay_mcp_oauth.sql' },
  { file: '0235_fecha_liquidacion_bancaria.sql', sha256: '14d0739d416a2a979c9052a6ed7e482efe047737a89f33677d8654af0f068d3e', eligibleName: '20261224110000_replay_fecha_liquidacion_bancaria.sql' },
  { file: '0236_mcp_vinculos_bancarios.sql', sha256: 'a4490f9079bde49451cc894399e1e3d6be3f37ae94e523bda9a157e5f634307e', eligibleName: '20261224110100_replay_mcp_vinculos_bancarios.sql' },
  { file: '0237_comprobacion_aplicacion_0233_0236.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261224203000_replay_comprobacion_aplicacion_0233_0236.sql' },
  { file: '0238_mcp_accesos_semanales.sql', sha256: 'd96a690b413bb972472bcda093879b81e4a7bb56c7d0be69256e42f16392af0e', eligibleName: '20261224205000_replay_mcp_accesos_semanales.sql' },
  { file: '0239_comprobacion_aplicacion_0238.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261224210000_replay_comprobacion_aplicacion_0238.sql' },
  { file: '0240_banco_vinculos_pdf_movimiento.sql', sha256: '06d675075a5394473a37426c295e62cff2fc7a800acdeb429ffcb2484993cfb9', eligibleName: '20261226040609_replay_banco_vinculos_pdf_movimiento.sql' },
  { file: '0241_comprobacion_aplicacion_0240.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261226050529_replay_comprobacion_aplicacion_0240.sql' },
  { file: '0242_mcp_expediente.sql', sha256: '72464b9e13aac044905f9893de3fe608d6e70d57073746da3547bd60ed4897db', eligibleName: '20261228010000_replay_mcp_expediente.sql' },
  { file: '0243_comprobacion_aplicacion_0242.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228032048_replay_comprobacion_aplicacion_0242.sql' },
  { file: '0244_sustitucion_rep.sql', sha256: '15371720b57be187c91f7436b3b39f653d6b10997b8a03469679d6abbcd80256', eligibleName: '20261228050000_replay_sustitucion_rep.sql' },
  { file: '0245_comprobacion_aplicacion_0244.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228055431_replay_comprobacion_aplicacion_0244.sql' },
  { file: '0246_mcp_sustitucion_rep.sql', sha256: 'b9f8d21b3d11bc49ac27383570353a8a241e011eb9b1c946bce7cd442b9788ca', eligibleName: '20261228071000_replay_mcp_sustitucion_rep.sql' },
  { file: '0247_comprobacion_aplicacion_0246.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228075510_replay_comprobacion_aplicacion_0246.sql' },
  { file: '0248_revision_lote_cobros.sql', sha256: '8fb81b80e1c13a8878cc4e1a9a9ed341f878a4494884df550f16d76424accf52', eligibleName: '20261228093000_replay_revision_lote_cobros.sql' },
  { file: '0249_comprobacion_aplicacion_0248.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228111022_replay_comprobacion_aplicacion_0248.sql' },
  { file: '0250_cobros_agrupados.sql', sha256: '8b7dfa6b102747c0dd66a58bf2ce9540abfe0c3f2eea02266f7d6a0f30869692', eligibleName: '20261228111430_replay_cobros_agrupados.sql' },
  { file: '0251_comprobacion_aplicacion_0250.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228150000_replay_comprobacion_aplicacion_0250.sql' },
  { file: '0252_rep_fiscal.sql', sha256: 'a5edd3224630c783c596f25634e22c5d9b640b7e8ba91dfd3d9f3ef8fe9797c9', eligibleName: '20261228151223_replay_rep_fiscal.sql' },
  { file: '0253_comprobacion_aplicacion_0252.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228155900_replay_comprobacion_aplicacion_0252.sql' },
  { file: '0254_mcp_documentos_rep.sql', sha256: '9592e9f77bdfc294a0c3b69ca2aa6486644ca3b55aa7498a372f9add7572ad93', eligibleName: '20261228220140_replay_mcp_documentos_rep.sql' },
  { file: '0255_comprobacion_aplicacion_0254.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261228222802_replay_comprobacion_aplicacion_0254.sql' },
  { file: '0256_mcp_consulta_erp.sql', sha256: 'ac00343b29847b2e6e27cfa2f9cab003af834d26103ac1db3920342c1679816a', eligibleName: '20261228234318_replay_mcp_consulta_erp.sql' },
  { file: '0257_comprobacion_aplicacion_0256.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229013131_replay_comprobacion_aplicacion_0256.sql' },
  { file: '0258_conciliacion_repartos.sql', sha256: '1b40d8071b483a0150f92db465330e608575b0cadd8df64ad9861178ccafcb53', eligibleName: '20261229035805_replay_conciliacion_repartos.sql' },
  { file: '0259_comprobacion_aplicacion_0258.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229101823_replay_comprobacion_aplicacion_0258.sql' },
  { file: '0260_cxp_remesas.sql', sha256: '36f07f5494ba9da6cb170eba9b660a19c3cdb2df1c1126356e5eee2ded300094', eligibleName: '20261229120000_replay_cxp_remesas.sql' },
  { file: '0261_comprobacion_aplicacion_0260.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229161822_replay_comprobacion_aplicacion_0260.sql' },
  { file: '0262_publicacion_dof_usd.sql', sha256: '0761a740fc51f512f7c6c670f3ccbb12f0efd09529853576b126785bd42c6148', eligibleName: '20261229162247_replay_publicacion_dof_usd.sql' },
  { file: '0263_comprobacion_aplicacion_0262.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229170832_replay_comprobacion_aplicacion_0262.sql' },
  { file: '0264_pago_proveedor_fecha_libre.sql', sha256: '87673620a11cd4c4f050a70335ea22a598b84d6b495560283a23c8c436ead153', eligibleName: '20261229182733_replay_pago_proveedor_fecha_libre.sql' },
  { file: '0265_pago_proveedor_fecha_libre_2.sql', sha256: '589abbf7009a57cd5ffd68abcb7d1f678cda7042851efb1c899a7072dd3d4a78', eligibleName: '20261229183149_replay_pago_proveedor_fecha_libre_2.sql' },
  { file: '0266_traspasos_historicos.sql', sha256: '1efd623cf2875783f09329ab47fef4dbdaf133035f08835eeac95c06f39b0565', eligibleName: '20261229190000_replay_traspasos_historicos.sql' },
  { file: '0267_mcp_traspasos_historicos.sql', sha256: 'caec8ca23f5d8f06dc8cd3c572527bcf55b3a1cc417d1bcbb2d11ea83fa1f36f', eligibleName: '20261229190100_replay_mcp_traspasos_historicos.sql' },
  { file: '0268_comprobacion_aplicacion_0267.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229200938_replay_comprobacion_aplicacion_0267.sql' },
  { file: '0269_mcp_revision_individual.sql', sha256: 'e63512ef2928a2377be7a4aa6ae0d1af73955dc1b4315e7bc9a0e5e4db851044', eligibleName: '20261229202000_replay_mcp_revision_individual.sql' },
  { file: '0270_comprobacion_aplicacion_0269.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229211809_replay_comprobacion_aplicacion_0269.sql' },
  { file: '0271_permiso_mcp_rep.sql', sha256: '68ed84d478acd29021affb55d3621e94a40e0541cd5ce50539d601223924e0bf', eligibleName: '20261229212200_replay_permiso_mcp_rep.sql' },
  { file: '0272_comprobacion_aplicacion_0271.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261229234243_replay_comprobacion_aplicacion_0271.sql' },
  { file: '0273_consolidacion_embarques.sql', sha256: 'cc659c76fbc915dfcf3b33d4d75e3861f20b67c3ae875630e233e3ad57c361af', eligibleName: '20261230010000_replay_consolidacion_embarques.sql' },
  { file: '0274_comprobacion_aplicacion_0273.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230014615_replay_comprobacion_aplicacion_0273.sql' },
  { file: '0275_ag19_facturas.sql', sha256: '52f45a6d79a134ac3c2b0fefb367faeb53332d3c34421ad3e25bc70e16b7a2a5', eligibleName: '20261230014855_replay_ag19_facturas.sql' },
  { file: '0276_ag19_depositos.sql', sha256: '3097f744861830842d354d4c5915a4deae189bf7f1e1de3dbaa4601f0901a244', eligibleName: '20261230014856_replay_ag19_depositos.sql' },
  { file: '0277_comprobacion_aplicacion_0276.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230022920_replay_comprobacion_aplicacion_0276.sql' },
  { file: '0278_librepaq_paridad_rep.sql', sha256: '1ad7fc6b57dacc75525f4b85e0e8d320914c300d4c2f79d2067f38ef1fe84a2d', eligibleName: '20261230025100_replay_librepaq_paridad_rep.sql' },
  { file: '0279_mcp_paridad_cobro.sql', sha256: '74007f7759dbdeb2d192476cdfa9b7adc9768f6095f4177be0bfe913616e3273', eligibleName: '20261230025101_replay_mcp_paridad_cobro.sql' },
  { file: '0280_comprobacion_aplicacion_0279.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230034627_replay_comprobacion_aplicacion_0279.sql' },
  { file: '0281_librepaq_cron_vault.sql', sha256: '5cb4e7e6cd100cd0b5301a1c1f5e5c8e3b95889a07a62d14bb1963ab8e2f415d', eligibleName: '20261230154810_replay_librepaq_cron_vault.sql' },
  { file: '0282_comprobacion_aplicacion_0281.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230162153_replay_comprobacion_aplicacion_0281.sql' },
  { file: '0283_librepaq_cadencia.sql', sha256: '7994fe82d82dd970cd2793fce4f3b7e237af96a0198f8421705288ef7331c90d', eligibleName: '20261230201352_replay_librepaq_cadencia.sql' },
  { file: '0284_comprobacion_aplicacion_0283.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230203831_replay_comprobacion_aplicacion_0283.sql' },
  { file: '0285_mcp_lecturas.sql', sha256: '88a18345720ff8eceb052ba817894302798eec40d54183b0a2cce14f58986de3', eligibleName: '20261230204318_replay_mcp_lecturas.sql' },
  { file: '0286_mcp_excepciones.sql', sha256: 'b52c52a795e013743c63e0aaaa3b10300e357038370700116c2814ceffe0d192', eligibleName: '20261230204319_replay_mcp_excepciones.sql' },
  { file: '0287_mcp_finanzas.sql', sha256: 'd113643e667ac6e27bab29bbbe68774795bf3d3b1265fa906e658f5a95c7397a', eligibleName: '20261230204320_replay_mcp_finanzas.sql' },
  { file: '0288_mcp_operaciones.sql', sha256: '779849709c6753b55009537b1f5e10c13f415d724c81b1699e54b4141e2b8359', eligibleName: '20261230204321_replay_mcp_operaciones.sql' },
  { file: '0289_comprobacion_aplicacion_0285_0288.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230211935_replay_comprobacion_aplicacion_0285_0288.sql' },
  { file: '0290_librepaq_tandas.sql', sha256: 'a4d263c8995e1b32f9ab97e282dee440ae1b92c15c93e6541e1ef4c572014ba7', eligibleName: '20261230212159_replay_librepaq_tandas.sql' },
  { file: '0291_comprobacion_aplicacion_0290.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261230213237_replay_comprobacion_aplicacion_0290.sql' },
  { file: '0292_carta_encomienda_agentes_aduanales.sql', sha256: '4dcda1debd0d6e080ea6a6e3395fdbf22ab026f79ff0726bdf88535686b49187', eligibleName: '20261230234335_replay_carta_encomienda_agentes_aduanales.sql' },
  { file: '0293_comisiones_aprobacion_previa.sql', sha256: 'ccf5621d915a59156eab3fcfe8ac41b2bf5f5849af9c5d59972a0e83a4207296', eligibleName: '20261231085622_replay_comisiones_aprobacion_previa.sql' },
  { file: '0294_cierre_fcl_alertas.sql', sha256: 'a2535d3e390111a8a9f563017af2cab94e097f37f11dd4359b6af75fd9423fd7', eligibleName: '20261231185000_replay_cierre_fcl_alertas.sql' },
  { file: '0295_mcp_operaciones_embarque.sql', sha256: '25e4eb7a7bc681c17a5b05d69469bb74a4a4de54a4ed7108677b718f32ed012e', eligibleName: '20261231185001_replay_mcp_operaciones_embarque.sql' },
  { file: '0296_mcp_anticipo_proveedor.sql', sha256: 'ce31a44d8de9ea601f735c378c6d374894e5a52a4941c37e2f7b0af73f31f4ba', eligibleName: '20261231185002_replay_mcp_anticipo_proveedor.sql' },
  { file: '0297_comprobacion_aplicacion_0296.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261231212738_replay_comprobacion_aplicacion_0296.sql' },
  { file: '0298_extracto_rep_dos_dias.sql', sha256: 'e0e8c5db40c7cf04022f478f2b94c9e14b22a840a17e95ddf0b0f680ade01fa8', eligibleName: '20261231231500_replay_extracto_rep_dos_dias.sql' },
  { file: '0299_comprobacion_aplicacion_0298.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20261231232749_replay_comprobacion_aplicacion_0298.sql' },
  { file: '0300_ag18_liberar_cotizacion_historica.sql', sha256: 'f38e8f25bf8cbfeadf79a654fa436e8cdbbb68f6cd22b16d74d9039c6a36e4ee', eligibleName: '20261231234130_replay_ag18_liberar_cotizacion_historica.sql' },
  { file: '0301_comprobacion_aplicacion_0300.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270101001922_replay_comprobacion_aplicacion_0300.sql' },
  { file: '0302_rep_agrupado.sql', sha256: '2ab8ca9414bbd119ae4891ee3d56780f09f75089d2a0d3244f310fd91a25d4c7', eligibleName: '20270101002205_replay_rep_agrupado.sql' },
  { file: '0303_comprobacion_aplicacion_0302.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270101181414_replay_comprobacion_aplicacion_0302.sql' },
  { file: '0304_cierre_rep_historico.sql', sha256: '9457c6dd77dd62200900b150fd07baecd98c00f81446ab848502dca8655f878d', eligibleName: '20270101202331_replay_cierre_rep_historico.sql' },
  { file: '0305_comprobacion_aplicacion_0304.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270101212504_replay_comprobacion_aplicacion_0304.sql' },
  { file: '0306_vinculos_nc_historicos.sql', sha256: 'bb9fadba33f3c9a07222e0773cf630b67fa55f939dc8f1b00b32cd24a435e46f', eligibleName: '20270101215845_replay_vinculos_nc_historicos.sql' },
  { file: '0307_comprobacion_aplicacion_0306.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270101231845_replay_comprobacion_aplicacion_0306.sql' },
  { file: '0308_auxiliar_rep_agrupado.sql', sha256: '0b882032daac88f277685ebd54fde0e6e3200b5ea8109c6c2914a7d62787a757', eligibleName: '20270101232135_replay_auxiliar_rep_agrupado.sql' },
  { file: '0309_comprobacion_aplicacion_0308.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102001838_replay_comprobacion_aplicacion_0308.sql' },
  { file: '0310_mcp_compras_nacionales.sql', sha256: '23e61f35667af149d168af67d20ae1907d5736004f3e7d8321df03f34c15ff60', eligibleName: '20270102002129_replay_mcp_compras_nacionales.sql' },
  { file: '0311_comprobacion_aplicacion_0310.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102015305_replay_comprobacion_aplicacion_0310.sql' },
  { file: '0312_cierre_mensual_indexado.sql', sha256: '6e0974927839d3844ff64e7cb4bb0c2e980f8baab61677a7cf14ea3a1cbd149b', eligibleName: '20270102015627_replay_cierre_mensual_indexado.sql' },
  { file: '0313_comprobacion_aplicacion_0312.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102025005_replay_comprobacion_aplicacion_0312.sql' },
  { file: '0314_consolidacion_documental_embarques.sql', sha256: '042a89643b3ee8d3f237a311a3f4df8e4ef17fd908a9ef4d7cd2dde39dd779b9', eligibleName: '20270102025236_replay_consolidacion_documental_embarques.sql' },
  { file: '0315_comprobacion_aplicacion_0314.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102031223_replay_comprobacion_aplicacion_0314.sql' },
  { file: '0316_reintegros_conciliados.sql', sha256: '0da2e83db230cc0d49ca41b3335a563d97c841df4db848061d5435aef89fe818', eligibleName: '20270102031459_replay_reintegros_conciliados.sql' },
  { file: '0317_comprobacion_aplicacion_0316.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102041724_replay_comprobacion_aplicacion_0316.sql' },
  { file: '0318_auditoria_embarques_mcp.sql', sha256: '011dac5f625617bf438210db64806e2305fe4ccdd8d3ec3885f61e82ac842142', eligibleName: '20270102042111_replay_auditoria_embarques_mcp.sql' },
  { file: '0319_mcp_documentos_embarques.sql', sha256: '81d43f70a60a059a90e8ae8255a60fc0e755afc3d08b1baa6977a87a58f0a03d', eligibleName: '20270102042112_replay_mcp_documentos_embarques.sql' },
  { file: '0320_mcp_auditoria_financiera_embarque.sql', sha256: '763fe102130f96f9f619a04a3f19ff654f4c79583ab44b56933bb1c673fc5f06', eligibleName: '20270102042113_replay_mcp_auditoria_financiera_embarque.sql' },
  { file: '0321_catalogo_auditoria_embarques.sql', sha256: '957dbe70101460c445339a3a7d95c170ef75497d28dae2ec60d81f04f85ef3fb', eligibleName: '20270102042114_replay_catalogo_auditoria_embarques.sql' },
  { file: '0322_consolidacion_complementaria.sql', sha256: '59355b285bfd774b457b9abffa48b8aa64efe9c0a6acaefe13973e66d661ac3d', eligibleName: '20270102042115_replay_consolidacion_complementaria.sql' },
  { file: '0323_estimacion_complementaria_reportes.sql', sha256: 'd643fbc375032458781f8eb751063c037cad8a03a9e26d871fcb7c576b74c7f9', eligibleName: '20270102042116_replay_estimacion_complementaria_reportes.sql' },
  { file: '0324_mcp_previsualizacion_complementaria.sql', sha256: 'f8be91349edb0ecf533b77e8a3882936a21d7dbc742780fba8b6203179fd572c', eligibleName: '20270102042117_replay_mcp_previsualizacion_complementaria.sql' },
  { file: '0325_atribucion_costos_conciliacion.sql', sha256: '3abdd4c7cda21115d632d703bdb664916cb2bb92c94f0e51e995514bf58b0d0b', eligibleName: '20270102042118_replay_atribucion_costos_conciliacion.sql' },
  { file: '0326_comprobacion_aplicacion_0318_0325.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102051402_replay_comprobacion_aplicacion_0318_0325.sql' },
  { file: '0327_cierre_mensual_por_lote.sql', sha256: '6fd00a4996684294c032d79336c544b1afe71a494bbb90e96baf3921c978021b', eligibleName: '20270102051956_replay_cierre_mensual_por_lote.sql' },
  { file: '0328_comprobacion_aplicacion_0327.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102064748_replay_comprobacion_aplicacion_0327.sql' },
  { file: '0329_conciliacion_bancaria_extracto.sql', sha256: '813f6673d1b9aa59d07722cb006a617292b1e178e419a47e35ce43ca022363d5', eligibleName: '20270102125605_replay_conciliacion_bancaria_extracto.sql' },
  { file: '0330_comprobacion_aplicacion_0329.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102132244_replay_comprobacion_aplicacion_0329.sql' },
  { file: '0331_mcp_alertas_y_lote.sql', sha256: 'ee650578c37fe8676b5093f14c30a6fbf9e4db9369c40d5cc6a82cd6ac6cde9a', eligibleName: '20270102132717_replay_mcp_alertas_y_lote.sql' },
  { file: '0332_mcp_cuota_retry_after.sql', sha256: 'e47ee32fbe432d40d3099e77c09674eb3d85baa8f9098464dc16332d96b9dbb4', eligibleName: '20270102132718_replay_mcp_cuota_retry_after.sql' },
  { file: '0333_comprobacion_aplicacion_0331_0332.sql', sha256: '17db4fd369edb9244b9f91d9aeed145c3d04ad8ba6e95d06247f07a63527d11a', eligibleName: '20270102135422_replay_comprobacion_aplicacion_0331_0332.sql' },
];
const NONDEPLOYABLE_SQL = [
  ['archive/2026-11-23/0104_tarifa_aerea_escalas.sql', 'b4cc96958bfc3c374247d46a15bb0df8bb8fc97e08cae1dbd9ab47e30854589f'],
  ['archive/2026-11-23/0105_pricing_complejidad_baja_tarifa_vigente.sql', '5450e71c06e72e4e1551a6316dc718af2a88bf244a89778f1994ea1976907276'],
  ['corrections/0107_pricing_tarifa_vigente_acl.sql', '649d85ce3a01aab000650f1a2712311c5ae5e210f41e37c5a6bea4575c2401fd'],
];
const PRICING_TARIFA_ACL = 'corrections/0107_pricing_tarifa_vigente_acl.sql';
const ARCHIVED_METADATA = [
  [`${ARCHIVE}/meta/0022_snapshot.json`, '002a1cff39197fe3431f23193a4229e1c845cbcd0ab5eaa074efded812b0081d'],
  [`${ARCHIVE}/meta/_journal.json`, '10745ad2cc8bcbf4a6559dda414296966a372ca162fbd6e1ac3d6b382eb96288'],
];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function pinned(root, file, expected) {
  const bytes = fs.readFileSync(path.join(root, DIR, file));
  if (hash(bytes) !== expected) throw new Error(`Isolated history hash mismatch: ${file}`);
  return bytes.toString('utf8');
}

function rejectEligibleCopies(root) {
  const forbidden = new Set(HISTORY.map(item => item.sha256));
  forbidden.add(AUTHORITY_PREIMAGES_SHA256);
  const archivedAndCorrections = new Set(NONDEPLOYABLE_SQL.map(([, expected]) => expected));
  for (const expected of archivedAndCorrections) forbidden.add(expected);
  const drizzleDir = path.join(root, 'drizzle/migrations');
  for (const file of fs.readdirSync(drizzleDir).filter(file => file.endsWith('.sql'))) {
    if (archivedAndCorrections.has(hash(fs.readFileSync(path.join(drizzleDir, file))))) {
      throw new Error(`Test-only replay must not be deployment-eligible: ${file}`);
    }
  }
  const dir = path.join(root, 'supabase/migrations');
  for (const file of fs.readdirSync(dir).filter(file => file.endsWith('.sql'))) {
    if (forbidden.has(hash(fs.readFileSync(path.join(dir, file))))) {
      throw new Error(`Test-only replay must not be deployment-eligible: ${file}`);
    }
  }
}

/** Returns only the current journal sources; recovered history is verified too. */
export function readIsolatedDrizzleReplay(root = process.cwd()) {
  const mapping = JSON.parse(fs.readFileSync(path.join(root, 'drizzle/replay.json'), 'utf8'));
  rejectEligibleCopies(root);
  const out = new Map();
  for (const item of HISTORY) {
    const sql = pinned(root, item.file, item.sha256);
    if (!item.eligibleName) continue;
    const source = fs.readFileSync(path.join(root, 'drizzle/migrations', item.file));
    if (hash(source) !== item.sha256) throw new Error(`Immutable source changed: ${item.file}`);
    if (fs.existsSync(path.join(root, 'supabase/migrations', item.eligibleName))) {
      throw new Error(`Test-only replay must not be deployment-eligible: ${item.eligibleName}`);
    }
    const entries = mapping.filter(entry => entry.file === item.file);
    if (entries.length !== 1 || entries[0].scope !== 'isolated-ci'
      || entries[0].sha256 !== item.sha256 || entries[0].composition
      || JSON.stringify(entries[0].replays) !== JSON.stringify([item.file])) {
      throw new Error(`Isolated history mapping mismatch: ${item.file}`);
    }
    out.set(item.file, sql);
  }
  if (mapping.filter(entry => entry.scope === 'isolated-ci').length !== out.size) {
    throw new Error('Unreviewed isolated history mapping');
  }
  for (const [file, expected] of [...ARCHIVED_METADATA, ...NONDEPLOYABLE_SQL]) pinned(root, file, expected);
  return out;
}

export function listIsolatedHistory(root = process.cwd()) {
  readIsolatedDrizzleReplay(root);
  pinned(root, AUTHORITY_PREIMAGES, AUTHORITY_PREIMAGES_SHA256);
  return HISTORY.flatMap(({ file }) => file.startsWith('0092_')
    ? [`${DIR}/${AUTHORITY_PREIMAGES}`, `${DIR}/${file}`]
    : file === '0107_pricing_solicitud_terrestre.sql'
      ? [`${DIR}/${file}`, `${DIR}/${PRICING_TARIFA_ACL}`]
      : [`${DIR}/${file}`]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv[2] !== 'list') throw new Error('Usage: node control.mjs list');
  console.log(listIsolatedHistory().join('\n'));
}
