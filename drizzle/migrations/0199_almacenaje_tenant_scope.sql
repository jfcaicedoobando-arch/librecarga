-- La restricción de organización activa se aplica incluso si en el futuro se
-- añade otra política permisiva. Los clientes siguen entrando por las RPC.
CREATE POLICY almacenaje_servicios_tenant_scope ON public.almacenaje_servicios
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.rls_tenant_scope_ok(organization_id))
  WITH CHECK (public.rls_tenant_scope_ok(organization_id));
--> statement-breakpoint
CREATE POLICY almacenaje_salidas_tenant_scope ON public.almacenaje_salidas
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.rls_tenant_scope_ok(organization_id))
  WITH CHECK (public.rls_tenant_scope_ok(organization_id));
