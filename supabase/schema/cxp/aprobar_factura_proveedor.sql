-- 0295 comparte el motor privado de la aprobación y conserva el actor de la web.
CREATE OR REPLACE FUNCTION public.aprobar_factura_proveedor(p_id uuid,p_aprobar boolean,
 p_motivo text DEFAULT NULL,p_expected_updated_at timestamptz DEFAULT NULL)
RETURNS public.proveedor_facturas LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RETURN mcp_privado.aprobar_compra(p_id,p_aprobar,p_motivo,p_expected_updated_at,auth.uid(),public.org_scope());
END $$;
REVOKE ALL ON FUNCTION public.aprobar_factura_proveedor(uuid,boolean,text,timestamptz) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aprobar_factura_proveedor(uuid,boolean,text,timestamptz) TO authenticated,service_role;
