import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { admin } from "../queryKeys";
import { controlIntegration, loadIntegration, loadIntegrations, type Command } from "../services/integraciones";

export function useAdminIntegrations(search: string, filter: string, page: number) {
  return useQuery({
    queryKey: admin.integrationsList(search, filter, page),
    queryFn: () => loadIntegrations(search, filter, page),
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useIntegrationDetail(org: string) {
  return useQuery({
    queryKey: admin.integration(org),
    queryFn: () => loadIntegration(org),
    retry: false,
    refetchInterval: 60_000,
  });
}

type Pending = { action: Command; revision: number; requestId: string };

export function useIntegrationControls() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const client = useQueryClient();
  const operation = useMutation({
    mutationFn: controlIntegration,
    retry: false,
    onSettled: async () => {
      setPending(null);
      setReason("");
      await client.invalidateQueries({ queryKey: admin.integrations });
    },
  });
  return { pending, setPending, operation, reason, setReason };
}
