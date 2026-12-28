-- Restaurar la superficie privada de 0244 tras las concesiones globales del laboratorio.
REVOKE ALL ON public.sustituciones_rep FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.sustituciones_rep TO service_role;
REVOKE ALL ON FUNCTION public._sustitucion_rep_paso(), public._sustitucion_rep_guard(), public._sustitucion_rep_cerrar()
  FROM PUBLIC,anon,authenticated;
