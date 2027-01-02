CREATE OR REPLACE FUNCTION mcp_privado.previsualizar_fusion(a public.mcp_accesos,p jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE
  id_origen uuid;
  id_destino uuid;
  vista jsonb;
  compras integer;
  complementaria boolean;
BEGIN
  IF p-ARRAY['origen','destino','costos']<>'{}' OR NOT(p ?& ARRAY['origen','destino']) THEN
    RAISE EXCEPTION 'MCP_DATOS';
  END IF;
  IF coalesce(a.perfil->>'rol','') NOT IN ('admin','admin_org') OR a.org IS NULL THEN
    RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
  END IF;
  id_origen := (p->>'origen')::uuid;
  id_destino := (p->>'destino')::uuid;
  IF id_origen IS NULL OR id_destino IS NULL OR id_origen=id_destino THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
  compras := cardinality(public._h14_cxp_baja_embarque(id_origen,a.org));
  complementaria := compras>0 OR p?'costos';
  IF complementaria THEN
    BEGIN
      vista := mcp_privado.consolidacion_complementaria_vista(a.org,id_origen,id_destino,coalesce(p->'costos','[]'));
    EXCEPTION WHEN invalid_parameter_value THEN
      RAISE EXCEPTION 'MCP_DATOS';
    END;
  ELSE
    vista := public._consolidacion_documental_vista(a.org,id_origen,id_destino);
    IF mcp_privado.embarque_retenido(a.org,id_origen) OR mcp_privado.embarque_retenido(a.org,id_destino) THEN
      vista := vista || jsonb_build_object('apto',false,'revision',NULL,
        'bloqueos',vista->'bloqueos'||jsonb_build_array('Hay un expediente retenido por una incidencia legal.'));
    END IF;
  END IF;
  -- Lista positiva. La fotografía auditada y las filas de banco permanecen en el ERP.
  RETURN jsonb_build_object(
    'apto',vista->'apto','bloqueos',vista->'bloqueos','revision',vista->'revision',
    'origen',jsonb_build_object('id',vista->'origen'->'id',
      'folio',mcp_privado.identificador_transporte(vista->'origen'->>'folio'),
      'master',mcp_privado.identificador_transporte(vista->'origen'->>'master')),
    'destino',jsonb_build_object('id',vista->'destino'->'id',
      'folio',mcp_privado.identificador_transporte(vista->'destino'->>'folio'),
      'master',mcp_privado.identificador_transporte(vista->'destino'->>'master')),
    'house',mcp_privado.identificador_transporte(vista->>'house'),
    'contenedor',mcp_privado.identificador_transporte(vista->>'contenedor'),
    'factura',mcp_privado.identificador_transporte(vista->>'factura'),
    'importe',vista->'importe','moneda',vista->'moneda','consolidado',vista->'consolidado',
    'modalidad',CASE WHEN complementaria THEN 'complementaria' ELSE 'documental' END,
    'comprasOrigen',compras,'costos',coalesce(vista->'costos','[]'::jsonb),
    'costosOrigen',(SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',c->'id','moneda',c->'moneda','monto',c->'monto','facturaId',c->'facturaId',
      'factura',mcp_privado.identificador_transporte(c->>'factura')))),'[]')
      FROM jsonb_array_elements(vista->'costosOrigen') c),
    'costosDestino',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c->'id','moneda',c->'moneda','monto',c->'monto')),'[]')
      FROM jsonb_array_elements(coalesce(vista->'costosDestino','[]')) c)
  );
END;
$$;
REVOKE ALL ON FUNCTION mcp_privado.previsualizar_fusion(public.mcp_accesos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
