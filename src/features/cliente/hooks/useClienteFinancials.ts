import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { fetchClienteFinancials, type FetchClienteFinancialsOptions } from "@/features/cliente/services";

export function useClienteFinancials(
  clienteId: string | undefined,
  options?: FetchClienteFinancialsOptions,
) {
  const includeProfit = options?.includeProfit ?? true;
  return useQuery({
    queryKey: [...queryKeys.clienteFinancials.byCliente(clienteId), includeProfit],
    queryFn: () => fetchClienteFinancials(clienteId!, { includeProfit }),
    enabled: !!clienteId,
  });
}
