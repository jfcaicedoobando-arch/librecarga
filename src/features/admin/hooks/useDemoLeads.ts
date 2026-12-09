import { useQuery } from "@tanstack/react-query";
import { fetchDemoLeads } from "@/features/admin/services/demoLeads";
import { queryKeys } from "@/lib/query";

/** Lista de leads capturados desde el diálogo "Probar demo" (sólo super_admin). */
export function useDemoLeads() {
  return useQuery({
    queryKey: queryKeys.demoLeads.all,
    queryFn: fetchDemoLeads,
  });
}
