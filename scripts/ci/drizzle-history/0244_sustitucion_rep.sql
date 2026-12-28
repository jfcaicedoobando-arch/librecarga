-- La sustitución nunca cancela el cobro. Sólo el adaptador fiscal autenticado
-- escribe en esta bitácora. Las confirmaciones de emisión y cancelación son distintas.
CREATE TABLE public.sustituciones_rep (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pago_id uuid NOT NULL REFERENCES public.pagos_factura(id),
  version_pago timestamptz NOT NULL,
  original uuid NOT NULL,
  proveedor_original text NOT NULL,
  respaldo_original text NOT NULL,
  revision text NOT NULL,
  actor uuid NOT NULL,
  creado timestamptz NOT NULL DEFAULT now(),
  fase text NOT NULL DEFAULT 'emitiendo' CHECK (fase IN
    ('emitiendo','sin_timbre','emitido','cancelando','rechazada','finalizada')),
  sustituto uuid UNIQUE,
  proveedor_nuevo text UNIQUE,
  respaldo_nuevo text,
  folio integer,
  serie text,
  timbrado timestamptz,
  cancela uuid,
  solicitado timestamptz,
  acuse text,
  cerrado timestamptz,
  CHECK (sustituto <> original AND proveedor_nuevo <> proveedor_original),
  CHECK (fase IN ('emitiendo','sin_timbre') OR
    num_nonnulls(sustituto,proveedor_nuevo,respaldo_nuevo,timbrado,folio)=5),
  CHECK (fase NOT IN ('cancelando','rechazada','finalizada') OR num_nonnulls(cancela,solicitado)=2),
  CHECK (fase <> 'finalizada' OR num_nonnulls(acuse,cerrado)=2)
);
--> statement-breakpoint
CREATE UNIQUE INDEX sustituciones_rep_abierta ON public.sustituciones_rep(pago_id)
  WHERE fase NOT IN ('finalizada','sin_timbre');
--> statement-breakpoint
ALTER TABLE public.sustituciones_rep ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sustituciones_rep FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.sustituciones_rep TO service_role;
--> statement-breakpoint
CREATE FUNCTION public._sustitucion_rep_paso() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p public.pagos_factura;
BEGIN
  SELECT * INTO STRICT p FROM public.pagos_factura WHERE id=NEW.pago_id FOR UPDATE;
  IF p.organization_id <> NEW.organization_id OR p.deleted_at IS NOT NULL
    OR p.estado_rep <> 'Timbrado' OR p.rep_cancellation_status <> 'none' OR p.rep_cancelado_en IS NOT NULL
    OR p.uuid_rep::uuid IS DISTINCT FROM NEW.original OR p.facturapi_rep_id IS DISTINCT FROM NEW.proveedor_original
    OR p.rep_xml_backup_path IS DISTINCT FROM NEW.respaldo_original OR p.updated_at <> NEW.version_pago
    OR p.fecha_pago <= public.cierre_periodo_fecha(p.organization_id)
    OR NOT EXISTS (SELECT FROM public.facturas f WHERE f.id=p.factura_id AND f.organization_id=p.organization_id
      AND f.deleted_at IS NULL AND f.metodo_pago='PPD' AND f.ambiente=p.ambiente AND f.evaluacion_fiscal IS NULL
      AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada') AND f.uuid_fiscal IS NOT NULL) THEN
    RAISE EXCEPTION 'LC_REP_SUSTITUCION_DESACTUALIZADA' USING ERRCODE='23514';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.fase='emitiendo' AND NEW.sustituto IS NULL AND NEW.proveedor_nuevo IS NULL THEN RETURN NEW; END IF;
  ELSIF (OLD.id,OLD.pago_id,OLD.organization_id,OLD.original,OLD.proveedor_original,OLD.respaldo_original,
          OLD.actor,OLD.creado,OLD.revision,OLD.version_pago) IS NOT DISTINCT FROM
        (NEW.id,NEW.pago_id,NEW.organization_id,NEW.original,NEW.proveedor_original,NEW.respaldo_original,
          NEW.actor,NEW.creado,NEW.revision,NEW.version_pago) THEN
    IF OLD.fase='emitiendo' AND NEW.fase IN ('sin_timbre','emitido') THEN RETURN NEW; END IF;
    IF (OLD.sustituto,OLD.proveedor_nuevo,OLD.respaldo_nuevo,OLD.serie,OLD.folio,OLD.timbrado) IS NOT DISTINCT FROM
       (NEW.sustituto,NEW.proveedor_nuevo,NEW.respaldo_nuevo,NEW.serie,NEW.folio,NEW.timbrado) AND
       ((OLD.fase='emitido' AND NEW.fase='cancelando') OR
        (OLD.fase='cancelando' AND NEW.fase IN ('rechazada','finalizada')
         AND (OLD.cancela,OLD.solicitado) IS NOT DISTINCT FROM (NEW.cancela,NEW.solicitado))) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'LC_REP_SUSTITUCION_TRANSICION' USING ERRCODE='23514';
END $$;
--> statement-breakpoint
CREATE FUNCTION public._sustitucion_rep_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Incluye notificaciones del PAC, consultas de estatus y cancelación ordinaria.
  IF EXISTS (SELECT FROM public.sustituciones_rep s WHERE s.pago_id=OLD.id AND s.fase NOT IN ('finalizada','sin_timbre')) THEN
    RAISE EXCEPTION 'LC_REP_SUSTITUCION_ACTIVA' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE FUNCTION public._sustitucion_rep_cerrar() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE ruta text := 'https://www.facturapi.io/v2/invoices/' || NEW.proveedor_nuevo;
BEGIN
  -- La fase y el canje se confirman en la misma transacción. No se escribe estado_rep.
  UPDATE public.pagos_factura SET
    rep_cancelado_uuid=uuid_rep, rep_cancelado_facturapi_id=facturapi_rep_id,
    uuid_rep=upper(NEW.sustituto::text), facturapi_rep_id=NEW.proveedor_nuevo,
    rep_xml_backup_path=NEW.respaldo_nuevo, rep_xml_url=ruta||'/xml', rep_pdf_url=ruta||'/pdf',
    serie_rep=NEW.serie, folio_rep=NEW.folio, timbrado_rep_en=NEW.timbrado, timbrado_rep_por=NEW.actor,
    rep_motivo_cancel=NULL, rep_reconciliacion_checked_at=NULL, rep_error=NULL
  WHERE id=NEW.pago_id AND organization_id=NEW.organization_id AND uuid_rep::uuid=NEW.original
    AND facturapi_rep_id=NEW.proveedor_original AND estado_rep='Timbrado' AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_REP_SUSTITUCION_DESACTUALIZADA' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._sustitucion_rep_paso(), public._sustitucion_rep_guard(), public._sustitucion_rep_cerrar()
  FROM PUBLIC,anon,authenticated;
CREATE TRIGGER sustitucion_rep_paso BEFORE INSERT OR UPDATE ON public.sustituciones_rep
  FOR EACH ROW EXECUTE FUNCTION public._sustitucion_rep_paso();
CREATE TRIGGER sustitucion_rep_cerrar AFTER UPDATE ON public.sustituciones_rep
  FOR EACH ROW WHEN (NEW.fase='finalizada') EXECUTE FUNCTION public._sustitucion_rep_cerrar();
CREATE TRIGGER a01_sustitucion_rep_guard BEFORE UPDATE ON public.pagos_factura
  FOR EACH ROW WHEN (OLD.uuid_rep IS NOT NULL) EXECUTE FUNCTION public._sustitucion_rep_guard();
CREATE POLICY sustitucion_rep_scope ON public.sustituciones_rep AS RESTRICTIVE TO authenticated
  USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (public.rls_tenant_scope_ok(organization_id));
