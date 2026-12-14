export const bridgeKeys = {
  all: (org: string) => ["librepaq", org] as const,
  status: (org: string, page: number, historyPage = 0) => [...bridgeKeys.all(org), "status", page, historyPage] as const,
  comparison: (org: string, period: string) => [...bridgeKeys.all(org), "reconciliation", period] as const,
  journal: (org: string, period: string, metric: string, page: number) =>
    [...bridgeKeys.comparison(org, period), metric, page] as const,
  catalogs: (org: string) => [...bridgeKeys.all(org), "catalogs"] as const,
  detail: (org: string, id: string) => [...bridgeKeys.all(org), "detail", id] as const,
};
