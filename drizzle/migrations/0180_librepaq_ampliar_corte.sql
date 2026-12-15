-- La fecha confirmada no cambia hasta recibir el acuse de LibrePaq.
ALTER TABLE public.lp_connections ADD COLUMN requested_cutoff date;
--> statement-breakpoint
CREATE FUNCTION public.lp_guard_cutoff() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.company IS NOT NULL AND
     (NEW.company IS DISTINCT FROM OLD.company OR NEW.rfc IS DISTINCT FROM OLD.rfc
      OR NEW.org IS DISTINCT FROM OLD.org OR NEW.cutoff>OLD.cutoff
      OR NEW.requested_cutoff>OLD.cutoff) THEN
    RAISE EXCEPTION 'LC_CUTOFF_MISMATCH';
  END IF;
  IF OLD.state='connecting' AND NEW.state='connecting' AND
    NEW.requested_cutoff IS DISTINCT FROM OLD.requested_cutoff THEN
    RAISE EXCEPTION 'LC_CUTOFF_MISMATCH';
  END IF;
  IF NEW.cutoff<>OLD.cutoff AND NOT (OLD.state='connecting' AND NEW.state='paused'
    AND NEW.cutoff=coalesce(OLD.requested_cutoff,OLD.cutoff)) THEN
    RAISE EXCEPTION 'LC_CUTOFF_MISMATCH';
  END IF;
  IF OLD.state='connecting' AND NEW.state='paused'
     AND NEW.cutoff<>coalesce(OLD.requested_cutoff,OLD.cutoff) THEN
    RAISE EXCEPTION 'LC_CUTOFF_MISMATCH';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.lp_guard_cutoff() FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE TRIGGER lp_guard_cutoff BEFORE UPDATE ON public.lp_connections
FOR EACH ROW EXECUTE FUNCTION public.lp_guard_cutoff();
