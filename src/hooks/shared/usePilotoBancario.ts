import { useEffect, useMemo, useState } from "react";
import { useOrgFilter } from "./useOrgFilter";
import { conciliacion2027 } from "@/lib/conciliacion2027";
import { consultarPiloto } from "@/services/conciliacion2027";

// No ejecutar el importador monetario al desconocer el estado del piloto.
export function usePilotoBancario(intento = 0): boolean | null {
  const { organizationId, orgListo } = useOrgFilter();
  const [result, setResult] = useState<{ scope: object; active: boolean }>();
  const id = orgListo && organizationId && !conciliacion2027 ? organizationId : null;
  const scope = useMemo(() => ({ id, intento }), [id, intento]);
  useEffect(() => {
    let current = true;
    if (id) {
      consultarPiloto(id).then(
        (active) => { if (current) setResult({ scope, active }); },
        () => { if (current) setResult(undefined); },
      );
    }
    return () => { current = false; };
  }, [id, scope]);
  if (conciliacion2027) return true;
  if (!id) return null;
  return result?.scope === scope ? result.active : null;
}
