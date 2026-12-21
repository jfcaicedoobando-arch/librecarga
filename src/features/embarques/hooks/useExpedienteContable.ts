import { useQuery } from "@tanstack/react-query";
import { bridge, bridgeKeys } from "@/features/contabilidad";
import type { ExpedienteRespuesta } from "../domain/expedienteContable";

export function useExpedienteContable(org: string, shipment: string) {
  return useQuery({
    queryKey: bridgeKeys.shipment(org, shipment),
    queryFn: () => bridge<ExpedienteRespuesta>(org, "shipment", { id: shipment }),
    retry: false,
  });
}
