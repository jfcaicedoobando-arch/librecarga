-- Al cancelar el expediente duplicado AG18 sólo se libera su cotización.
-- Una aceptación comercial posterior sigue exigiendo el tipo de cambio.
DO $ag18_tc$
DECLARE
  cuerpo text:=pg_get_functiondef('public._cotizacion_tc_transicion()'::regprocedure);
  ancla text:=$punto$    RAISE EXCEPTION 'LC_COT_TC_REQUERIDO: captura el tipo de cambio antes de enviar o aceptar';$punto$;
  liberacion text:=$fragmento$    -- Misma liberación transaccional que el handover y el alta de borrador.
    -- Debe conservarse íntegra la cotización salvo vínculo, estado y fecha de edición.
    IF TG_RELID='public.cotizaciones'::regclass AND TG_OP='UPDATE'
       AND OLD.estado='En operación' AND NEW.estado='Aceptada'
       AND OLD.embarque_id IS NOT NULL AND NEW.embarque_id IS NULL
       AND OLD.tipo_cambio_usd IS NULL AND NEW.tipo_cambio_usd IS NULL
       AND OLD.deleted_at IS NULL AND OLD.organization_id=NEW.organization_id AND OLD.id=NEW.id
       AND current_setting('app.liberando_papelera',true)='on'
       AND (to_jsonb(NEW)-ARRAY['estado','embarque_id','updated_at']) =
           (to_jsonb(OLD)-ARRAY['estado','embarque_id','updated_at'])
       AND EXISTS(
         SELECT FROM public.embarque_consolidaciones c
         JOIN public.mcp_solicitudes s ON s.id=c.solicitud AND s.org=c.organization_id AND s.persona=c.actor
         JOIN public.embarques e ON e.id=c.origen AND e.organization_id=c.organization_id
         WHERE c.origen=OLD.embarque_id AND c.organization_id=OLD.organization_id
           AND c.actor=auth.uid() AND c.creado=transaction_timestamp()
           AND e.cotizacion_id=OLD.id AND e.estado='Cancelado' AND e.deleted_at IS NULL
           AND s.acuse IS NULL AND s.datos->>'accion'='consolidacion_embarques'
           AND (s.datos->>'origen')::uuid=c.origen AND (s.datos->>'destino')::uuid=c.destino
       )
    THEN RETURN NEW; END IF;
$fragmento$;
BEGIN
  IF cardinality(string_to_array(cuerpo,ancla)) IS DISTINCT FROM 2
     OR strpos(cuerpo,'public.embarque_consolidaciones')>0
     OR strpos(cuerpo,'public._cotizacion_mezcla_tc(NEW.id,NEW.conceptos_venta)')=0
  THEN RAISE EXCEPTION 'AG18_DEFINICION_TC'; END IF;
  EXECUTE replace(cuerpo,ancla,liberacion||ancla);
END $ag18_tc$;
