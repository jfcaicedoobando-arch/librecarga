-- OPE2-01. El UPDATE del embarque mantiene el bloqueo de fila que también
-- adquieren los escritores de vínculos financieros (a00_h14_guard_escritura).
-- Se conserva la comprobación temprana de CxC/CxP de la RPC, pero el trigger
-- es la autoridad final para cualquier ruta, incluso dentro de la misma tx.
CREATE OR REPLACE FUNCTION public.embarques_assert_cancelacion_sin_cxc_cxp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_proformas uuid[];
  v_facturas uuid[];
  v_estado public.estado_factura;
BEGIN
  IF NEW.estado = 'Cancelado' AND OLD.estado <> 'Cancelado' THEN
    v_proformas := public._h14_proformas_baja_embarque(OLD.id, OLD.organization_id);
    v_facturas := public._h14_facturas_baja_embarque(OLD.id, OLD.organization_id, v_proformas);
    SELECT f.estado INTO v_estado
      FROM public.facturas f
     WHERE f.organization_id = OLD.organization_id AND f.id = ANY(v_facturas)
       AND f.deleted_at IS NULL AND f.estado NOT IN ('Cancelada','Sustituida')
     ORDER BY f.estado = 'Borrador' LIMIT 1;
    IF v_estado = 'Borrador' THEN
      RAISE EXCEPTION 'LC_CANCEL_CON_FACTURA_BORRADOR: elimina las facturas en borrador del embarque antes de cancelarlo';
    ELSIF v_estado IS NOT NULL THEN
      RAISE EXCEPTION 'LC_CANCEL_CON_CXC: cancela o sustituye las facturas de cliente antes de cancelar el embarque';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.proveedor_facturas pf
       WHERE pf.organization_id = OLD.organization_id AND pf.embarque_id = OLD.id
         AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
    ) THEN
      RAISE EXCEPTION 'LC_CANCEL_CON_CXP: cancela las facturas de proveedor antes de cancelar el embarque';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.proformas p
       WHERE p.organization_id = OLD.organization_id AND p.id = ANY(v_proformas)
         AND p.deleted_at IS NULL AND p.estado_proforma NOT IN ('cancelada','facturada')
         AND p.consolidada_en IS NULL
    ) THEN
      RAISE EXCEPTION 'LC_CANCEL_CON_PROFORMA: cancela las proformas del embarque antes de cancelarlo';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.embarques_assert_cancelacion_sin_cxc_cxp() FROM PUBLIC, anon, authenticated, service_role;

--> statement-breakpoint

DO $$
DECLARE
  v_def text := pg_get_functiondef('public.avanzar_estado_embarque(uuid,text,text,text,text,uuid)'::regprocedure);
  v_flag text := $flag$  PERFORM set_config('app.via_rpc_estado', '1', true);$flag$;
BEGIN
  IF md5(v_def) <> 'c25dffb41670b18f21c3c071bd9eebb9' OR strpos(v_def, v_flag) = 0 THEN
    RAISE EXCEPTION 'Definición cambió: avanzar_estado_embarque';
  END IF;
  EXECUTE replace(v_def, v_flag, '');
END;
$$;

--> statement-breakpoint

-- OPE2-02. La escritura real cubre altas, aceptación manual y de portal,
-- consolidación y conversión. Permitir retirar o rechazar una proforma vieja.
CREATE OR REPLACE FUNCTION public._proforma_validar_embarque_operativo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ids uuid[];
  v_emb record;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.estado_proforma = 'cancelada' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.estado_cliente = 'rechazada'
     AND NEW.estado_proforma IS NOT DISTINCT FROM OLD.estado_proforma
     AND NEW.embarque_id IS NOT DISTINCT FROM OLD.embarque_id
     AND NEW.embarques_ids IS NOT DISTINCT FROM OLD.embarques_ids
     AND OLD.deleted_at IS NULL THEN RETURN NEW; END IF;
  v_ids := public._h14_grafo_fila_baja(NEW.organization_id, 'proformas', to_jsonb(NEW));
  FOR v_emb IN
    SELECT e.estado, e.deleted_at FROM public.embarques e
     WHERE e.organization_id = NEW.organization_id AND e.id = ANY(v_ids)
     ORDER BY e.id FOR NO KEY UPDATE
  LOOP
    IF v_emb.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'LC_EMBARQUE_ELIMINADO: el embarque ya fue eliminado' USING ERRCODE = '23514';
    ELSIF v_emb.estado = 'Cancelado' THEN
      RAISE EXCEPTION 'LC_EMBARQUE_CANCELADO: no se pueden generar, aceptar o facturar proformas de un embarque cancelado'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public._proforma_validar_embarque_operativo() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER b10_proforma_embarque_operativo
  BEFORE INSERT OR UPDATE OF embarque_id, embarques_ids, proformas_origen, deleted_at, estado_cliente,
    estado_proforma, factura_id, factura_secundaria_id, enviada_at ON public.proformas
  FOR EACH ROW EXECUTE FUNCTION public._proforma_validar_embarque_operativo();

--> statement-breakpoint

-- El prechequeo de conversión precede al bloqueo de proformas: limitarlo a
-- la organización activa y confirmar de nuevo al escribir con el trigger.
CREATE OR REPLACE FUNCTION public.convertir_proformas_a_factura_check_embarque_vivo(p_proforma_ids uuid[])
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_emb record;
BEGIN
  SELECT e.expediente, e.deleted_at, e.estado INTO v_emb
    FROM public.proformas p
    JOIN public.embarques e ON e.organization_id = p.organization_id
      AND (e.id = p.embarque_id OR e.id = ANY(p.embarques_ids))
   WHERE p.id = ANY(p_proforma_ids) AND p.organization_id = public.org_scope()
     AND (e.deleted_at IS NOT NULL OR e.estado = 'Cancelado')
   LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_emb.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_EMBARQUE_ELIMINADO: el embarque % ya fue eliminado; no se puede facturar sus proformas', v_emb.expediente
      USING ERRCODE = '23514', HINT = coalesce(v_emb.expediente, '');
  END IF;
  RAISE EXCEPTION 'LC_EMBARQUE_CANCELADO: no se pueden facturar proformas de un embarque cancelado'
    USING ERRCODE = '23514';
END;
$$;

--> statement-breakpoint

-- OPE2-03. Sólo el cálculo del nuevo contenedor puede producir demoras
-- automáticas. El resto del detalle conserva mapeo, tarifas e impuestos.
DO $$
DECLARE
  v_def text := pg_get_functiondef('public.duplicar_embarque_completo(uuid,jsonb,uuid)'::regprocedure);
  v_filtro text := 'WHERE embarque_id = p_embarque_origen_id AND deleted_at IS NULL;';
BEGIN
  IF md5(v_def) <> '68a68d27e5fa170c0261cfd6950153e8' OR regexp_count(v_def, v_filtro) <> 2 THEN
    RAISE EXCEPTION 'Definición cambió: duplicar_embarque_completo';
  END IF;
  EXECUTE replace(v_def, v_filtro,
    $nuevo$AS detalle
    WHERE embarque_id = p_embarque_origen_id AND deleted_at IS NULL
      AND detalle.origen IS DISTINCT FROM 'demoras_auto';$nuevo$);
END;
$$;

--> statement-breakpoint

-- OPE2-04. La autorización pertenece al cargo revisado, incluso después
-- de renombrarlo. Registrar el motivo sin copiar textos ni importes.
CREATE OR REPLACE FUNCTION public._demora_autorizacion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb;
  v_texto text := coalesce(v_new->>'concepto', v_new->>'descripcion');
  v_es boolean := public._es_concepto_demora(v_texto, NEW.origen);
  v_cambio boolean := false;
  v_reclasificada boolean;
  v_importe boolean;
BEGIN
  IF coalesce(current_setting('lc.demora_autorizacion', true), '') <> '1' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.autorizada_por := NULL; NEW.autorizada_at := NULL; NEW.motivo_rechazo := NULL;
      NEW.autorizacion_estado := CASE WHEN v_es THEN 'pendiente' ELSE 'no_aplica' END;
      v_cambio := v_es AND NEW.deleted_at IS NULL;
    ELSE
      v_old := to_jsonb(OLD);
      NEW.autorizacion_estado := OLD.autorizacion_estado; NEW.autorizada_por := OLD.autorizada_por;
      NEW.autorizada_at := OLD.autorizada_at; NEW.motivo_rechazo := OLD.motivo_rechazo;
      v_reclasificada := v_es IS DISTINCT FROM public._es_concepto_demora(
        coalesce(v_old->>'concepto', v_old->>'descripcion'), OLD.origen);
      v_importe := v_new->'monto' IS DISTINCT FROM v_old->'monto'
        OR v_new->'total' IS DISTINCT FROM v_old->'total'
        OR v_new->'cantidad' IS DISTINCT FROM v_old->'cantidad'
        OR v_new->'precio_unitario' IS DISTINCT FROM v_old->'precio_unitario'
        OR v_new->'moneda' IS DISTINCT FROM v_old->'moneda';
      IF (OLD.autorizacion_estado = 'no_aplica' AND v_es)
         OR (OLD.autorizacion_estado = 'autorizada' AND (v_importe OR v_reclasificada)) THEN
        NEW.autorizacion_estado := 'pendiente';
        NEW.autorizada_por := NULL; NEW.autorizada_at := NULL;
        v_cambio := NEW.deleted_at IS NULL;
        PERFORM public.registrar_bitacora('embarques', 'demora_requiere_revision', NEW.embarque_id, '',
          jsonb_build_object('tabla',TG_TABLE_NAME,'concepto_id',NEW.id,
            'cambio_clasificacion',v_reclasificada,'cambio_importe',v_importe), NEW.organization_id, auth.uid());
      END IF;
    END IF;
  END IF;

  IF NEW.autorizacion_estado IN ('pendiente','rechazada') AND NEW.deleted_at IS NULL THEN
    IF TG_TABLE_NAME = 'conceptos_venta' AND (v_new->>'proforma_id') IS NOT NULL
       AND (TG_OP = 'INSERT' OR (to_jsonb(OLD)->>'proforma_id') IS NULL) THEN
      RAISE EXCEPTION 'LC_DEMORA_NO_AUTORIZADA: un administrador debe autorizar la demora antes de proformarla'
        USING ERRCODE = 'P0001';
    END IF;
    IF TG_TABLE_NAME = 'conceptos_costo' AND v_new->>'estado_liquidacion' = 'Pagado'
       AND (TG_OP = 'INSERT' OR to_jsonb(OLD)->>'estado_liquidacion' IS DISTINCT FROM 'Pagado') THEN
      RAISE EXCEPTION 'LC_DEMORA_NO_AUTORIZADA: un administrador debe autorizar la demora antes de pagarla'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF v_cambio THEN
    PERFORM public._notificar_demora_por_autorizar(NEW.organization_id, NEW.embarque_id, v_texto);
  END IF;
  RETURN NEW;
END;
$$;

--> statement-breakpoint

-- OPE2-05. Mantener el alcance de cada rubro del cierre (documentos del
-- encabezado y primas informativas). No son saldos abiertos ni se suman
-- entre sí. Una paridad ausente invalida sólo el equivalente de ese rubro.
CREATE OR REPLACE FUNCTION public._totales_cierre_embarque(p_embarque uuid, p_org uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH documentos(rubro, moneda, monto, fecha, tc_documento) AS (
    SELECT 'cxc', f.moneda::text, f.total, f.fecha_emision, f.tipo_cambio
    FROM public.facturas f WHERE f.embarque_id = p_embarque AND f.organization_id = p_org
      AND f.deleted_at IS NULL AND f.estado <> 'Cancelada'
    UNION ALL
    SELECT 'cxp', pf.moneda::text, pf.total, pf.fecha_emision, pf.tipo_cambio_usd
    FROM public.proveedor_facturas pf WHERE pf.embarque_id = p_embarque AND pf.organization_id = p_org
      AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
    UNION ALL
    SELECT 'seguros_prima', s.moneda::text, s.prima, NULL, NULL
    FROM public.seguros_embarque s WHERE s.embarque_id = p_embarque AND s.organization_id = p_org
      AND s.deleted_at IS NULL
  ), valuacion AS (
    SELECT d.rubro, d.moneda, d.monto, t.tc, t.origen,
      CASE WHEN d.moneda IN ('MXN','USD','EUR') AND t.tc::text NOT IN ('NaN','Infinity','-Infinity')
           THEN round(d.monto * t.tc, 2) END AS mxn
    FROM documentos d
    JOIN public.embarques e ON e.id = p_embarque AND e.organization_id = p_org
    CROSS JOIN LATERAL public.tc_para_documento(d.fecha, d.moneda, d.tc_documento,
      CASE WHEN d.moneda = 'EUR' THEN e.tipo_cambio_eur ELSE e.tipo_cambio_usd END) t
  ), desglose AS (
    SELECT rubro, moneda, tc, origen, sum(monto) AS nominal,
           CASE WHEN count(mxn) = count(*) THEN sum(mxn) END AS equivalente_mxn
    FROM valuacion GROUP BY rubro, moneda, tc, origen
  ), rubros AS (
    SELECT r.nombre,
      CASE WHEN count(d.rubro) = count(d.equivalente_mxn) THEN coalesce(sum(d.equivalente_mxn),0) END AS total,
      coalesce(jsonb_agg(to_jsonb(d) - 'rubro' ORDER BY d.moneda,d.tc,d.origen)
        FILTER (WHERE d.rubro IS NOT NULL),'[]'::jsonb) AS detalle
    FROM (VALUES ('cxc'),('cxp'),('seguros_prima')) r(nombre)
    LEFT JOIN desglose d ON d.rubro = r.nombre GROUP BY r.nombre
  )
  SELECT jsonb_object_agg(nombre || '_total',total)
      || jsonb_build_object('moneda','MXN','desglose',jsonb_object_agg(nombre,detalle))
  FROM rubros;
$$;
REVOKE ALL ON FUNCTION public._totales_cierre_embarque(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

--> statement-breakpoint

DO $$
DECLARE
  v_def text := pg_get_functiondef('public._cerrar_embarque_confirmado(uuid,boolean)'::regprocedure);
  v_antes text := $antes$'totales', jsonb_build_object(
      'cxc_total', (SELECT COALESCE(sum(total),0) FROM facturas WHERE embarque_id = p_embarque_id AND deleted_at IS NULL AND estado <> 'Cancelada'),
      'cxp_total', (SELECT COALESCE(sum(total),0) FROM proveedor_facturas WHERE embarque_id = p_embarque_id AND deleted_at IS NULL AND estado <> 'Cancelada'),
      'seguros_prima_total', (SELECT COALESCE(sum(prima),0) FROM seguros_embarque WHERE embarque_id = p_embarque_id AND deleted_at IS NULL)
    )$antes$;
BEGIN
  IF md5(v_def) <> 'ec5fb0c3ba3689793de02cbb1f64e419' OR strpos(v_def,v_antes) = 0 THEN
    RAISE EXCEPTION 'Definición cambió: _cerrar_embarque_confirmado';
  END IF;
  EXECUTE replace(v_def,v_antes,
    $nuevo$'totales', public._totales_cierre_embarque(p_embarque_id, v_emb.organization_id)$nuevo$);
END;
$$;
