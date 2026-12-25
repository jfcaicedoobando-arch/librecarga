-- Correcciones del piloto. El RPC banco_estado_pdf ya bloqueó la cuenta y verificó la versión y los totales.
-- El historial autoritativo permanece en banco_versiones. Nunca reescribir los abonos o cargos del auxiliar.
CREATE OR REPLACE FUNCTION public.banco_pdf_proyectar(e public.banco_estados,l jsonb)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  cambios uuid[];
  retiros uuid[];
BEGIN
  IF EXISTS (SELECT FROM public.banco_estados b JOIN public.banco_versiones v ON v.estado_id=b.id AND v.version=b.version
     WHERE b.cuenta_id=e.cuenta_id AND b.id<>e.id AND b.desde<=e.hasta AND b.hasta>=e.desde AND v.estado='verified')
  OR EXISTS (SELECT FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id
     AND b.origen<>e.digest AND b.fecha BETWEEN e.desde AND e.hasta)
  THEN RAISE EXCEPTION 'LC_PDF_DUPLICADO'; END IF;

  -- Comprobar en ambos sentidos, en cualquier orden de carga, incluso con cero movimientos.
  IF EXISTS (
    SELECT FROM public.banco_estados d JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version
    WHERE d.organization_id=e.organization_id AND d.cuenta_id=e.cuenta_id AND d.moneda=e.moneda
      AND v.estado='verified' AND (
        (d.hasta=e.desde-1 AND (v.lectura->>'closing')::numeric IS DISTINCT FROM (l->>'opening')::numeric) OR
        (d.desde=e.hasta+1 AND (v.lectura->>'opening')::numeric IS DISTINCT FROM (l->>'closing')::numeric)
      )
  ) THEN RAISE EXCEPTION 'LC_PDF_CONTINUIDAD'; END IF;

  -- El id de origen sigue a la fila aunque se reordene. Comparar también página y texto antes de recortar.
  WITH previas AS (
    SELECT (x->>'id')::uuid id,x FROM public.banco_versiones v
    CROSS JOIN LATERAL jsonb_array_elements(v.lectura->'lines') x
    WHERE v.estado_id=e.id AND v.version=e.version AND v.estado='verified'
  ), nuevas AS (
    SELECT (y->>'id')::uuid id,y FROM jsonb_array_elements(l->'lines') y
  )
  SELECT coalesce(array_agg(p.id),'{}'),coalesce(array_agg(p.id) FILTER(WHERE n.id IS NULL),'{}')
    INTO cambios,retiros
    FROM previas p LEFT JOIN nuevas n ON n.id=p.id WHERE p.x IS DISTINCT FROM n.y;

  -- Un vínculo activo o una orden entre cuentas requiere reversión. Una baja física nunca debe
  -- romper las claves foráneas de su historial (incluida la anterior contraparte ya separada).
  IF EXISTS (
    SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=ANY(cambios)
      AND (a.evidencia_id=ANY(retiros) OR (a.reverso IS NULL AND NOT EXISTS (
        SELECT FROM public.banco_aplicaciones t WHERE t.reverso=a.id)))
  ) OR EXISTS (
    SELECT FROM public.banco_revision r WHERE r.evidencia_id=ANY(retiros) OR r.contraparte=ANY(retiros)
  ) OR EXISTS (
    SELECT FROM unnest(cambios) x WHERE
      (SELECT r.contraparte FROM public.banco_revision r WHERE r.evidencia_id=x ORDER BY r.id DESC LIMIT 1) IS NOT NULL
  ) THEN RAISE EXCEPTION 'LC_PDF_APLICADO'; END IF;

  DELETE FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest AND b.id=ANY(retiros);
  -- Liberar sólo las huellas modificadas para poder intercambiarlas o corregir repeticiones.
  UPDATE public.banco_evidencias b SET huella='revision:'||b.id
    WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest AND b.id=ANY(cambios);
  WITH datos AS (
    SELECT x.*,o.i,encode(sha256(convert_to(jsonb_build_array(x.date,trim(x.description),trim(x.reference),
      round(x.amount,2))::text,'UTF8')),'hex') AS firma
    FROM jsonb_array_elements(l->'lines') WITH ORDINALITY o(v,i)
    CROSS JOIN LATERAL jsonb_to_record(o.v) x(id uuid,date date,description text,reference text,amount numeric)
    WHERE x.id=ANY(cambios) OR NOT EXISTS (
      SELECT FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest AND b.id=x.id)
  ), existentes AS (
    SELECT b.huella,max(b.ocurrencia) n FROM public.banco_evidencias b
    WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest GROUP BY b.huella
  )
  INSERT INTO public.banco_evidencias AS b
    (id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,archivo,huella,ocurrencia,autor,origen)
  SELECT d.id,e.organization_id,e.cuenta_id,e.moneda,d.date,d.reference,d.description,d.amount,
    'estado-'||e.desde||'.pdf',d.firma,coalesce(a.n,0)+row_number() OVER(PARTITION BY d.firma ORDER BY d.i),
    auth.uid(),e.digest FROM datos d LEFT JOIN existentes a ON a.huella=d.firma
  ON CONFLICT (id) DO UPDATE SET fecha=excluded.fecha,referencia=excluded.referencia,
    concepto=excluded.concepto,importe=excluded.importe,huella=excluded.huella,ocurrencia=excluded.ocurrencia,
    autor=excluded.autor
  WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest AND b.id=ANY(cambios);
  IF (SELECT count(*) FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest)
      <>jsonb_array_length(l->'lines') THEN RAISE EXCEPTION 'LC_PDF_LECTURA'; END IF;

  -- Una rectificación no hereda como vigente una clasificación hecha sobre otros datos.
  INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor,historica)
  SELECT b.id,'Por identificar','Por revisar',true,'Revisar corrección del PDF en la versión '||(e.version+1),
    auth.uid(),coalesce((SELECT r.historica FROM public.banco_revision r
      WHERE r.evidencia_id=b.id ORDER BY r.id DESC LIMIT 1),false)
  FROM public.banco_evidencias b WHERE b.cuenta_id=e.cuenta_id AND b.origen=e.digest AND b.id=ANY(cambios)
    AND (EXISTS(SELECT FROM public.banco_revision r WHERE r.evidencia_id=b.id)
      OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=b.id));
END $$;
REVOKE ALL ON FUNCTION public.banco_pdf_proyectar(public.banco_estados,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Conservar en banco_operar todas las validaciones, el bloqueo de la cuenta y las autorizaciones de 0221.
-- Verificar que cada bloque se encuentra exactamente una vez antes de publicar la nueva definición.
DO $cortes$
DECLARE
 cuerpo text:=replace(pg_get_functiondef('public.banco_operar(uuid,text,jsonb)'::regprocedure),E'\r\n',E'\n');
 cambio record;
BEGIN
 FOR cambio IN SELECT * FROM (VALUES
 ($antes$'aperturas',coalesce((SELECT jsonb_agg(jsonb_build_object('desde',d.desde,
       'banco',(v.lectura->>'opening')::numeric,'auxiliar',CASE WHEN d.desde>=corte THEN
       saldo_inicial+coalesce((SELECT sum(m.abono-m.cargo) FROM public.bbva_movimientos m
         WHERE m.organization_id=org AND m.cuenta_bancaria_id=p_cuenta AND m.deleted_at IS NULL
           AND m.fecha>=corte AND m.fecha<d.desde),0) END) ORDER BY d.desde)
       FROM public.banco_estados d JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version
       WHERE d.organization_id=org AND d.cuenta_id=p_cuenta AND d.moneda=divisa AND v.estado='verified'
         AND d.desde BETWEEN inicio AND fin),'[]'),$antes$,
 $nuevo$'inicioIntercambio',(SELECT c.cutoff FROM public.lp_connections c WHERE c.org=org),
     'aperturas',coalesce((SELECT jsonb_agg(
       jsonb_build_object('desde',d.desde,'banco',(v.lectura->>'opening')::numeric+ajuste.previo,'auxiliar',a.vigente)
       ||CASE WHEN corte>d.desde AND corte<=d.hasta THEN
         jsonb_build_object('compararDesde',corte,'aperturaPdf',(v.lectura->>'opening')::numeric)
         ELSE '{}'::jsonb END
       ||CASE WHEN h.historico IS DISTINCT FROM a.vigente AND h.historico IS NOT NULL THEN
         jsonb_build_object('alCorte',h.historico) ELSE '{}'::jsonb END ORDER BY d.desde)
       FROM public.banco_estados d JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version
       CROSS JOIN LATERAL (
         SELECT CASE WHEN corte>d.desde AND corte<=d.hasta THEN coalesce((
           SELECT sum(b.importe) FROM public.banco_evidencias b
           WHERE b.organization_id=org AND b.cuenta_id=p_cuenta AND b.origen=d.digest AND b.fecha<corte
         ),0) ELSE 0 END AS previo
       ) ajuste
       CROSS JOIN LATERAL (
         SELECT CASE WHEN d.hasta>=corte THEN saldo_inicial+coalesce((
           SELECT sum(m.abono-m.cargo) FROM public.bbva_movimientos m WHERE m.organization_id=org
             AND m.cuenta_bancaria_id=p_cuenta AND m.deleted_at IS NULL AND m.fecha>=corte AND m.fecha<d.desde
         ),0) END AS vigente
       ) a
       CROSS JOIN LATERAL (
         SELECT CASE WHEN d.desde>corte THEN public.lp_bank_at(org,p_cuenta,d.desde-1) END AS historico
       ) h
       WHERE d.organization_id=org AND d.cuenta_id=p_cuenta AND d.moneda=divisa AND v.estado='verified'
         AND d.desde BETWEEN inicio AND fin),'[]'),$nuevo$),
 ($antes$AND m.fecha BETWEEN inicio-3 AND fin+3 AND (cierre IS NULL OR m.fecha>cierre)$antes$,
  $nuevo$AND m.fecha>=corte AND m.fecha BETWEEN inicio-3 AND fin+3 AND (cierre IS NULL OR m.fecha>cierre)$nuevo$),
 ($antes$IF mov.deleted_at IS NOT NULL OR sign(mov.abono-mov.cargo)<>sign(ev.importe) OR ev.moneda<>divisa$antes$,
  $nuevo$IF ev.fecha<corte OR mov.fecha<corte THEN RAISE EXCEPTION 'LC_BANCO_HISTORICA'; END IF;
       IF mov.deleted_at IS NOT NULL OR sign(mov.abono-mov.cargo)<>sign(ev.importe) OR ev.moneda<>divisa$nuevo$),
 ($antes$'reverso',z.reverso,'fecha',m.fecha,'referencia',m.referencia,'autor',z.autor,'creado',z.creado,$antes$,
  $nuevo$'reverso',z.reverso,'fecha',m.fecha,'referencia',m.referencia,'autor',z.autor,'creado',z.creado,
             'baja',public.lp_day(m.deleted_at),$nuevo$)
 ) AS cambios(anterior,nuevo) LOOP
   IF cardinality(string_to_array(cuerpo,cambio.anterior)) IS DISTINCT FROM 2 THEN
     RAISE EXCEPTION 'Definición inesperada en banco_operar';
   END IF;
   cuerpo:=replace(cuerpo,cambio.anterior,cambio.nuevo);
 END LOOP;
 EXECUTE cuerpo;
END $cortes$;
