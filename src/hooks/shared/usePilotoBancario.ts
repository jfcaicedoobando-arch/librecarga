import { useEffect, useState } from "react";
import { useOrgFilter } from "./useOrgFilter";
import { conciliacion2027 } from "@/lib/conciliacion2027";
import { consultarPiloto } from "@/services/conciliacion2027";

// No ejecutar el importador monetario al desconocer el estado del piloto.
export function usePilotoBancario(): boolean | null {
  const { organizationId, orgListo } = useOrgFilter();
  const [result, setResult] = useState<{ id: string; active: boolean }>();
  const id = orgListo && organizationId && !conciliacion2027 ? organizationId : null;
  useEffect(() => {
    let current = true;
    setResult(undefined);
    if (id) {
      consultarPiloto(id).then(
        (active) => { if (current) setResult({ id, active }); },
        () => { if (current) setResult(undefined); },
      );
    }
    return () => { current = false; };
  }, [id]);
  if (conciliacion2027) return true;
  if (!id) return null;
  return result?.id === id ? result.active : null;
}
