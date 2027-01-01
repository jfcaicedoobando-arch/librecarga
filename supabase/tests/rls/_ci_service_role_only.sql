-- ============================================================================
-- Lista canónica de funciones service_role-only (FIX4 tanda 4 · P3).
--
-- ÚNICA fuente de verdad del patrón "sólo service_role / llamadas internas
-- DEFINER". Se consume con \ir desde:
--   · _ci_post_migrate.sql            → re-cierra todo lo de la lista tras el
--                                       GRANT masivo del Postgres bare de CI.
--   · _ci_check_service_role_only.sql → candado bidireccional que corre ANTES
--                                       del re-cierre (ver su encabezado).
--   · ../fix4_service_role_only_grants.sql → verifica el estado ya re-cerrado.
--
-- El script deja la lista en la tabla TEMP de sesión `_ci_service_role_only`
-- (psql no empalma \ir dentro de una sentencia a medias, por eso el archivo
-- es autocontenido).
--
-- Reglas al tocar la lista:
--   · Toda función aquí listada DEBE traer su REVOKE en su propia migración
--     (el candado bidireccional falla si no).
--   · Toda función service_role-only nueva DEBE añadirse aquí en la misma PR
--     (el candado falla si falta).
--   · Si una función cambia de firma o se elimina, actualiza su entrada en la
--     misma PR (el candado marca entradas obsoletas).
-- ============================================================================

DROP TABLE IF EXISTS pg_temp._ci_service_role_only;
CREATE TEMP TABLE _ci_service_role_only (fn text);
INSERT INTO _ci_service_role_only (fn) VALUES
  -- REP agrupado. Sólo el servidor valida la conexión y procesa el abono.
  ('public.rep_agrupado_mcp(text, text)'),
  ('public.rep_agrupado(uuid, uuid, uuid, uuid, text, jsonb)'),
  -- AG19. Las rutas y los XML se resuelven en la función Edge.
  ('public.ag19_preparar_web(uuid, uuid, jsonb, jsonb)'),
  -- 0262. El trigger del catálogo USD conserva su cierre tras los privilegios del laboratorio.
  ('public._tc_dof_proteger_origen()'),
  -- Drizzle 0083 y 0092 cierran estos auxiliares antes del grant de pruebas.
  ('public._assert_receptor_fiscal_valido(uuid)'),
  ('public._calcular_demoras_montos_contenedor(uuid, uuid, uuid, integer, text)'),
  ('public._cxp_desvincular_por_rechazo(uuid, text)'),
  ('public._refact_reps_bloqueantes(uuid)'),
  ('public._resolver_proveedor_por_nombre(uuid, text)'),
  ('public.registrar_perfil_fiscal_emisor(uuid, text, uuid, timestamptz, integer, jsonb)'),
  ('public._perfil_fiscal_emisor_resultado(public.perfiles_fiscales_emisor, public.facturapi_credenciales, text)'),
  ('public.reservar_evento_facturapi_webhook(uuid, text, jsonb)'),
  ('public.finalizar_evento_facturapi_webhook(uuid, uuid, text, text, text, uuid, timestamptz, text, jsonb, text)'),
  ('public.purgar_facturapi_webhook_eventos()'),
  ('public.reservar_proforma_email(uuid, uuid, uuid, uuid, jsonb, text)'),
  ('public.finalizar_proforma_email(uuid, uuid, uuid)'),
  ('public._assert_concepto_no_proformado()'),
  ('public._assert_padre_misma_org()'),
  -- Ola P1 (P1-4): validación cross-org de cliente/cotización/proveedores.
  ('public._assert_relaciones_embarque(uuid, uuid, uuid, jsonb)'),
  -- R4: validación fiscal interna, nunca es una RPC del cliente.
  ('public._assert_iva_proforma_coherente(text, numeric, boolean)'),

  -- v15 (M-14): banda de plausibilidad del T/C en pagos CxC/CxP.
  ('public._assert_tc_banda()'),
  -- Trigger de tesorería: impide dar de baja cuentas con movimientos.
  ('public._cuenta_bancaria_guard_baja()'),
  -- Auditoría 23: triggers privados de integridad de aplicaciones/tesorería.
  ('public._guard_movimiento_anticipo_aplicado()'),
  ('public._guard_pago_anticipo_aplicado_edicion()'),
  -- AUD65-68: triggers privados de precision, moneda y version de factura/conceptos.
  ('public.guard_edicion_factura_proveedor()'),
  ('public._versionar_factura_proveedor()'),
  ('public._versionar_conceptos_factura_proveedor()'),
  -- v13.823.51 · candados multiempresa CRM + probabilidad terminal.
  ('public._cotizacion_oportunidad_misma_org()'),
  ('public._crm_actividad_entidad_misma_org()'),
  ('public._crm_probabilidad_terminal()'),
  ('public._crm_oportunidad_etapa_motivo_misma_org()'),
  -- v13.823.54 · candados cross-org restantes del CRM (origen, criterios,
  -- cumplimiento, comentarios) y notificación de comentario blindada.
  ('public._crm_oportunidad_requiere_origen()'),
  ('public._crm_criterio_etapa_misma_org()'),
  ('public._crm_cumplimiento_misma_org()'),
  ('public._crm_comentario_oportunidad_misma_org()'),
  -- Drizzle 0016: helper de trigger cerrado por el replay literal.
  ('public._crm_empresa_desde_cliente()'),
  -- v13.823.6x · candados CRM de conversión y sincronía con cotizaciones:
  -- son triggers/RPC internos DEFINER, nunca los llama el cliente.
  ('public._crm_actividad_toca_oportunidad()'),
  ('public._crm_sync_oportunidad_desde_cotizacion()'),
  ('public.crm_cerrar_oportunidad_desde_cotizacion()'),
  ('public.convertir_lead_rpc(uuid, boolean, uuid, text, numeric, text, date)'),
  ('public.crm_propagar_conversion_cliente(uuid, uuid, text)'),
  ('public.crm_notify_comentario_oportunidad()'),
  ('public._assert_periodo_abierto()'),
  -- Lectura bloqueada (FOR KEY SHARE) del estado del embarque: sólo la usan
  -- los triggers SECURITY DEFINER de bloqueo por cierre.
  ('public._assert_embarque_abierto_locked(uuid)'),
  ('public._assert_uuid_fiscal_single_write()'),
  ('public._audit_costos_repetidos(uuid)'),
  ('public._audit_embarques_agregar(jsonb, jsonb)'),
  ('public._audit_embarques_umbrales(uuid)'),
  -- Triggers de candados financieros (Ola E4): sólo los dispara el motor.
  ('public._bbva_guard_update()'),
  -- Bitácora financiera (N19): trigger interno, nunca lo llama un cliente.
  ('public._bitacora_cambio_financiero()'),
  -- FIX-H6-09: candado de pagos a proveedor; sólo lo dispara el motor.
  ('public.guard_pago_proveedor()'),
  -- Proveedores provisionales: triggers internos cerrados por forward separado.
  ('public._proveedor_factura_no_provisional()'),
  ('public._pago_proveedor_no_provisional()'),
  ('public._liquidacion_guard_estado()'),
  ('public._prohibir_delete_comisiones()'),
  ('public._cotizaciones_bloquear_auto_aceptacion()'),
  ('public._cotizaciones_bloquear_envio_sin_oportunidad()'),
  ('public._crear_embarque_replicar_conceptos(uuid, uuid, uuid, uuid[], jsonb)'),
  ('public._assert_cotizacion_venta_valida(uuid)'),
  ('public.calcular_comision_pago(uuid)'),
  ('public._embarque_aplicar_tarifa_decidida(uuid, uuid, uuid)'),
  ('public._crm_vincular_cotizacion_core(uuid, jsonb, uuid, uuid, text, uuid)'),
  -- Helper interno del flujo de aprobación CxP (SECURITY DEFINER, corre como
  -- dueño); no debe ser ejecutable directo por authenticated (Ola A 2026-08-28).
  ('public._cxp_validar_aprobacion(uuid, text)'),
  -- Cálculo interno de los tableros: sólo lo invocan las RPC DEFINER
  -- dashboard_summary()/dashboard_details() (enmascaran costos por rol).
  ('public._dashboard_details_calc()'),
  ('public._dashboard_summary_calc()'),
  -- Helper de rol interno (Ola E4): sólo lo usan RPC/policies DEFINER.
  ('public._es_rol_interno()'),
  -- Trigger de folio monotónico por serie (v13.823.43): sólo lo dispara el trigger.
  ('public._factura_serie_folio_monotonico()'),

  -- Trigger de alerta de retenciones vs NC (Sub-ola D): sólo lo dispara el trigger.
  ('public._nc_alerta_retenciones_pagadas()'),
  -- Trigger F5 (ronda 3): tope de saldo en NCs de proveedor; sólo el trigger.
  ('public._assert_nc_prov_no_excede_saldo()'),
  -- Trigger B-4 (v14-2): PUE de una sola exhibición; sólo lo dispara el trigger.
  ('public._assert_pago_pue_exhibicion_unica()'),
  ('public._nc_prov_tc_moneda_convertible()'),
  ('public._recalc_estado_proveedor_factura(uuid)'),
  ('public._recompute_totales_embarque(uuid)'),
  -- v15 (M-15): exposición de crédito sin checks de sesión (la usa el timbrado).
  ('public.credito_en_uso_mxn(uuid)'),
  ('public._reprocesar_comisiones_org(uuid)'),
  ('public._seed_demo_limpiar_financiero()'),
  ('public._sync_user_roles_desde_membership()'),
  ('public.adjuntar_xml_entrante_verificado(uuid, uuid, text, text, text, text, text, text, date, numeric, text, numeric)'),

  -- RPC vieja del buzón CxP (M-7): cerrada a todos en migraciones; el
  -- re-cierre la mantiene así (grant a service_role por compatibilidad con
  -- el post_migrate previo a FIX4).
  ('public.adjuntar_xml_factura_entrante(uuid, text, text, text, text, text, text, date, numeric, text)'),
  ('public.assert_pago_sin_rep_vivo_delete()'),
  -- Auditorías/backfills internos: los corre soporte con service_role.
  ('public.auditoria_pfc_huerfanos()'),
  ('public.backfill_conceptos_venta_facturados()'),
  ('public.backfill_proformas_aceptadas()'),
  ('public.calc_pago_retenciones()'),
  ('public.calcular_comision_pago()'),
  ('public.cierre_periodo_fecha(uuid)'),
  ('public.comision_embarques_de_factura(uuid)'),
  ('public.crm_backfill_cotizaciones_sin_oportunidad()'),
  ('public.cron_try_lock(text, integer, text)'),
  ('public.cron_unlock(text)'),
  -- Core interno del borrador de embarque (R201): sólo lo llaman los wrappers
  -- DEFINER (crear_embarque_borrador / ..._desde_cotizacion).
  ('public.crear_embarque_borrador_core(uuid)'),
  ('public.dashboard_details_datos()'),
  ('public.dashboard_summary_datos()'),
  ('public.email_send_log_touch(text, text, text, text, text)'),
  ('public.ensure_demo_membership(uuid)'),

  -- Función trigger de auth.users: la ejecuta el trigger, nunca un cliente.
  ('public.handle_new_user_signup()'),
  ('public.marcar_facturas_vencidas()'),
  ('public.nc_aplicadas_en_moneda_factura(uuid)'),
  ('public.notificar_uuid_cancelado_sat(uuid, jsonb)'),
  ('public.promover_embarque_por_liquidar(uuid)'),
  -- v13.808.0 (YAGNI Ola 10): retención de app_logs; sólo la corre el cron.
  ('public.purge_app_logs_old()'),
  ('public.registrar_comision_pendiente(uuid, uuid, text, text, text, text)'),
  ('public.reprocesar_comisiones_job()'),
  ('public.seed_demo_organization_core()'),
  ('public.seed_demo_organization_guarded(bigint)'),
  ('public.seleccionar_lote_sat_semanal(integer)'),
  ('public.tg_facturas_link_proforma()'),
  ('public.tg_liberar_folio_proveedor_factura()'),
  ('public.venta_embarque_mxn_neta(uuid, numeric, numeric)'),
  -- v13.823.296 (Ola v17 · fuente única del saldo): el cálculo canónico lo
  -- consumen sólo las envolturas de ACL saldo_factura/saldo_factura_bruto.
  ('public._saldo_factura_calc(uuid)'),
  -- v13.823.293: reversa del espejo bancario de un cobro con REP cancelado;
  -- la dispara el trigger de pagos_factura, nunca el cliente.
  ('public.reversar_movimiento_cobro_rep_cancelado(uuid)'),
  -- v13.823.296: auditoría informativa de cobranza; sólo la corre el cron.
  ('public.auditar_consistencia_cobranza()'),
   -- v13.823.309 (A-2): trigger que bloquea cambios financieros en embarques
   -- Cerrados; sólo lo invoca el propio trigger, nunca el cliente.
   ('public.tg_bloquear_financiero_embarque_cerrado()'),
   -- v13.823.392: helper interno que calcula el delta autoritativo de una tarifa
   -- sustituida en el flujo cotización→embarque. Sólo lo usan RPCs DEFINER.
   ('public._embarque_delta_tarifa_sustituida(uuid, uuid)'),
   -- AUD-ANALISIS-8: venta facturada neta por embarque; recibe la org como
   -- parámetro, así que sólo la invocan RPCs DEFINER ya acotadas a org_scope().
   ('public._venta_facturada_por_embarque(uuid)'),
   -- Pricing Fase 5: resolución interna de destinatarios y avisos de SLA.
   ('public._crm_pricing_destinatarios_modo(uuid, text)'),
   ('public.crm_pricing_avisos_sla()'),
   -- 0110: la validación MSDS sólo se invoca internamente.
   ('public._crm_pricing_hay_tarifa_vigente(uuid)'),
   ('public._crm_pricing_validar_msds()'),
   -- Replay Drizzle: helpers de trigger; nunca son RPCs del cliente.
   ('public._costeo_tarifa_solicitud_guard()'),
   ('public._crm_sol_pricing_before_ins()'),
   ('public._crm_empresa_estado_por_cliente()'),
  -- Attribution guard; invoked by the crm_empresas trigger, never a client RPC.
  ('public._crm_empresa_proteger_creador()'),
   ('public._crm_lead_sync_estado_empresa()'),
   -- Private explicit identity resolver, called only by authorized conversion RPCs.
   ('public._crm_empresa_para_conversion(uuid, uuid, uuid)'),
   ('public._crm_empresa_validar_lead()'),
   -- Timbrado evaluado y verificación fiscal desde las funciones Edge.
   ('public.validar_cotizacion_fiscal_envio(uuid, text, uuid)'),
   ('public.reservar_timbrado_isr(uuid, uuid, jsonb, jsonb)'),
   ('public.obtener_intento_timbrado_isr(uuid, uuid, text)'),
   ('public.registrar_resultado_timbrado_isr(uuid, text, text, jsonb)'),
   ('public.reservar_nota_credito_isr(uuid, uuid, uuid, timestamp with time zone)'),
   ('public.obtener_intento_nota_credito_isr(uuid, uuid, text)'),
   ('public.registrar_resultado_nota_credito_isr(uuid, uuid, text, text, jsonb)'),
   ('public.reservar_rep_isr(uuid, uuid, uuid, timestamp with time zone, jsonb)'),
   ('public.obtener_intento_rep_isr(uuid, uuid, text)'),
   ('public.registrar_resultado_rep_isr(uuid, uuid, text, text, jsonb)'),
   ('public._isr_rep_confirmado_webhook(uuid, uuid, text, text, text)'),
  -- 0123: trigger functions revoked from authenticated.
  ('public.guard_cxp_cancelacion_rol_financiero()'),
  ('public.assert_movimiento_pago_consistente()'),
  ('public._crm_sol_pricing_before_upd()'),
  ('public._costeo_cargo_fob_agente_misma_org()'),
  ('public._cxc_reabrir_cortes()'),
  -- 0128: trigger interno de conciliación proveedor_facturas ↔ costos.
  ('public._trg_pfc_sync_factura_embarque()'),
  -- 0130: helpers internos cerrados a service_role.
  ('public._recalc_anticipo_saldo(uuid)'),
  ('public._assert_cotizacion_convertible(uuid, uuid)'),
  ('public._convertir_proformas_insertar_conceptos(uuid, uuid[], uuid, boolean, moneda)'),
  -- 0132: helpers internos de comisión broker cerrados a service_role.
  ('public._broker_comision_embarque(uuid)'),
  ('public._broker_monto_renglon(uuid, numeric)'),
  -- 0133: jobs globales y recálculos internos cerrados a service_role.
  ('public.detectar_alertas_app_logs()'),
  ('public.expirar_cotizaciones_job()'),
  ('public.liberar_conceptos_de_proforma(uuid)'),
  ('public.recalcular_cobro_embarques(uuid[])'),
  ('public.recalcular_estado_liquidacion_factura(uuid)'),
  ('public.recompute_embarque_tiene_proforma(uuid)'),
  -- 0134: dispatch interno de email y helpers por-ID sin callers cliente.
  ('public.email_queue_dispatch()'),
  ('public.assert_transicion_embarque(public.estado_embarque, public.estado_embarque, text)'),
  ('public.cliente_requiere_autorizacion(uuid, text)'),
  ('public.convertir_proformas_a_factura_check_embarque_vivo(uuid[])'),
  ('public.embarque_operativo_completo(uuid)'),
  ('public.enforce_revalidacion_sin_cambios(uuid)'),
  -- LibrePaq. La Edge procesa la cola y los saldos con service_role.
  ('public.lp_enqueue(uuid, text, text)'),
  ('public.lp_claim(uuid)'),
  ('public.lp_ack(uuid, jsonb)'),
  ('public.lp_balances(uuid, date)'),
  ('public.lp_closing_origin(uuid, date, integer)'),
  ('public.lp_closing_summary(uuid, date)'),
  ('public.lp_closing_detail(uuid, date, integer, text)'),
  ('public.lp_history_preview(uuid, date, date)'),
  ('public.lp_prepare_history(uuid, date, date, date, uuid)'),
  ('public.lp_origin_inspection(uuid, text, uuid)'),
  ('public.lp_exceptions(uuid, uuid, jsonb)'),
  ('public.lp_exception_action(uuid, uuid, uuid, integer, text, uuid)'),
  ('public.lp_exception_history(uuid, uuid, uuid, integer)'),
  ('public.lp_seed(uuid, date)'),
  ('public.lp_source(uuid, text, text, date)'),
  -- 0175: métricas y controles administrativos exclusivos de la Edge.
  ('public.lp_technical_counts(uuid)'),
  ('public.lp_refresh_alerts(uuid)'),
  ('public.lp_admin_read(uuid, uuid, text, text, integer)'),
  ('public.lp_admin_action(uuid, uuid, bigint, uuid, text, text)'),
  -- 0187–0197: sólo los disparadores internos sincronizan y cierran almacenaje.
  ('public._almacenaje_vincular_embarque()'),
  ('public._almacenaje_sync_solicitud()'),
  ('public._almacenaje_sync_cotizacion()'),
  ('public._almacenaje_cierre_guard()'),
  -- 0204: auditoría R2 — helpers internos y rutas legacy cerradas a service_role.
  ('public.get_facturapi_api_key_internal(uuid, text)'),
  ('public.check_ratelimit(text, integer, integer)'),
  ('public.soft_delete_pago_factura(uuid)'),
  ('public.soft_delete_pago_proveedor(uuid)'),
  ('public._log_provisioning_step(uuid, text, text, text, integer, jsonb)'),
  ('public._cxc_filas_al_corte(uuid, date)'),
  ('public._cxc_calcular_corte(uuid, date)'),
  ('public._crm_pricing_avisar_cambio(uuid, uuid, uuid, text, text)'),
  ('public._notificar_demora_por_autorizar(uuid, uuid, text)'),
  -- 0206: auditoría R3 — helpers internos y guardias cerrados a service_role.
  ('public._assert_facturapi_admin(uuid)'),
  ('public._crm_empresa_proteger_broker()'),
  ('public.resolver_porcentaje_comision(uuid, uuid, uuid, uuid)'),
  ('public.resolver_clave_sat(uuid, text)'),
  ('public.cxp_umbral_sin_vinculo(uuid)'),
  ('public._cerrar_embarque_confirmado(uuid, boolean)'),
  -- 0219 y 0220. Sólo las funciones de servidor entregan evidencia y atienden MCP.
  ('public.lp_bank_next(uuid)'),
  ('public.lp_bank_ack(uuid, uuid, integer, timestamp with time zone, text)'),
  ('public.mcp_servicio(text, text, jsonb)'),
  ('public.mcp_operacion_embarque(text, uuid, text, jsonb)'),
  ('public.mcp_rep_contexto(text, uuid, uuid, uuid, uuid)'),
  ('public.mcp_validar_propuesta_rep(uuid, uuid, uuid, uuid, text)'),
  ('public.rep_fuente_fiscal(uuid, uuid, uuid)'),
  ('public.mcp_oauth_alta(uuid, uuid, text, text, text, boolean, timestamp with time zone)'),
  ('public.mcp_oauth_servicio(text, text, text, boolean, text, jsonb)'),
  -- 0225. El servicio consume la autorización. La programación es privada.
  ('public.lp_consume_bank_pulse(text)'),
  -- 0281. La verificación de la clave del trabajo contable es exclusiva del servidor.
  ('public.lp_cron_authorized(text)'),
  -- 0231. El sello sólo se genera a partir de la lectura del servidor.
  ('public.banco_pdf_sellar(uuid, uuid, uuid, uuid, text, jsonb, jsonb, boolean)');

