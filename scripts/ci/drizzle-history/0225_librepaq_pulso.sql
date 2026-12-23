-- Autorización independiente para el piloto en pausa. Sin alta explícita por el
-- propietario no hay tráfico. El cron contable y sus credenciales no cambian.
CREATE TABLE public.lp_bank_pulse (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  org uuid NOT NULL REFERENCES public.lp_connections(org) ON DELETE CASCADE,
  binding bytea NOT NULL CHECK(octet_length(binding)=32),
  endpoint_hash bytea NOT NULL CHECK(octet_length(endpoint_hash)=32),
  challenge bytea CHECK(octet_length(challenge)=32),
  expires_at timestamptz,
  request_id bigint,
  CHECK((challenge IS NULL)=(expires_at IS NULL))
);
--> statement-breakpoint
ALTER TABLE public.lp_bank_pulse ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.lp_bank_pulse FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo el propietario ejecuta este trabajo. Comprobar el destino antes de generar
-- la autorización. pg_net despacha tras el commit, cuando ya se puede consumir.
CREATE FUNCTION public.lp_schedule_bank_pulse() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p public.lp_bank_pulse; endpoint text; nonce text; request bigint;
BEGIN
 SELECT t.* INTO p FROM public.lp_bank_pulse t JOIN public.lp_connections c ON c.org=t.org
 WHERE c.state='paused' AND c.conciliacion_2027 AND NOT c.suspended
   AND nullif(c.company,'') IS NOT NULL AND nullif(c.credential,'') IS NOT NULL
   AND t.binding=sha256(convert_to(c.credential,'UTF8'))
   AND (t.expires_at IS NULL OR t.expires_at<=clock_timestamp())
 FOR UPDATE OF t SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 IF EXISTS(SELECT FROM vault.secrets WHERE name='librepaq_cron_secret') THEN RETURN; END IF;
 SELECT decrypted_secret INTO STRICT endpoint FROM vault.decrypted_secrets WHERE name='librepaq_sync_url';
 IF endpoint !~ '^https://[a-z0-9]{20}[.]supabase[.]co/functions/v1/librepaq-sync$'
   OR sha256(convert_to(endpoint,'UTF8')) IS DISTINCT FROM p.endpoint_hash
 THEN RAISE EXCEPTION 'Destino de comunicación no autorizado'; END IF;
 nonce:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 request:=net.http_post(url:=endpoint,
    headers:=jsonb_build_object('Content-Type','application/json','X-Cron-Secret',nonce),
    body:='{"action":"bank-pulse"}'::jsonb, timeout_milliseconds:=55000);
 IF request IS NULL THEN RAISE EXCEPTION 'No se programó el aviso'; END IF;
 UPDATE public.lp_bank_pulse SET challenge=sha256(convert_to(nonce,'UTF8')),
   expires_at=clock_timestamp()+interval '60 seconds',request_id=request WHERE org=p.org;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_schedule_bank_pulse() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El servicio sólo presenta la huella. Consumo atómico, sin organización ni
-- documentos elegidos por el llamador. Una desvinculación invalida el permiso.
CREATE FUNCTION public.lp_consume_bank_pulse(p_digest text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.lp_bank_pulse; ids jsonb;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 UPDATE public.lp_bank_pulse SET challenge=NULL,expires_at=NULL
   WHERE challenge=decode(p_digest,'hex') AND expires_at>clock_timestamp() RETURNING * INTO p;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM public.lp_connections c WHERE c.org=p.org
   AND c.state='paused' AND c.conciliacion_2027 AND NOT c.suspended
   AND nullif(c.company,'') IS NOT NULL AND nullif(c.credential,'') IS NOT NULL
   AND p.binding=sha256(convert_to(c.credential,'UTF8'))) THEN RETURN NULL; END IF;
 SELECT coalesce(jsonb_agg(x.id ORDER BY x.disponible,x.id),'[]'::jsonb) INTO ids FROM (
   SELECT b.id,b.disponible FROM public.banco_estados b
   JOIN public.lp_connections c ON c.org=b.organization_id
   JOIN public.cuentas_bancarias a ON a.id=b.cuenta_id AND a.organization_id=c.org
   WHERE c.org=p.org AND b.enlace=p.binding AND b.entregada<b.version AND b.disponible<=clock_timestamp()
     AND a.deleted_at IS NULL AND a.activa AND a.moneda::text=b.moneda
     AND c.company=b.destino AND c.rfc=b.rfc AND c.cutoff<=b.desde
   ORDER BY b.disponible,b.id LIMIT 4
 ) x;
 RETURN jsonb_build_object('org',p.org,'ids',ids);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_consume_bank_pulse(text) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.lp_consume_bank_pulse(text) TO service_role;
--> statement-breakpoint
DO $schedule$
BEGIN
 IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL AND to_regnamespace('net') IS NOT NULL THEN
   PERFORM cron.schedule('librepaq-bank-pulse','*/5 * * * *','SELECT public.lp_schedule_bank_pulse()');
 END IF;
END $schedule$;
