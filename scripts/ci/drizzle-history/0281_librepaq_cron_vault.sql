-- El cron de LibrePaq puede usar una clave propia generada en Vault.
-- Sólo el servidor verifica la huella. Ninguna clave se devuelve por RPC.
CREATE FUNCTION public.lp_cron_authorized(p_digest text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$'
    OR to_regclass('vault.decrypted_secrets') IS NULL THEN RETURN false; END IF;
 RETURN (
   SELECT count(*)=1 AND coalesce(bool_and(
     s.decrypted_secret ~ '^lp1_[0-9a-f]{64}$'
     AND sha256(convert_to(s.decrypted_secret,'UTF8'))=decode(p_digest,'hex')
   ),false)
   FROM vault.decrypted_secrets s WHERE s.name='librepaq_cron_secret'
 );
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_cron_authorized(text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_cron_authorized(text) TO service_role;
