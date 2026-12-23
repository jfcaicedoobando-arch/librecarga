export const bridgeKeys = {
  view: (org: string, entry: string) => ["librepaq-view", org, entry] as const,
  all: (org: string) => ["librepaq", org] as const,
  exceptions: (org: string) => [...bridgeKeys.all(org), "exceptions"] as const,
  cases: (org: string, mine: boolean, filters: object) => [...bridgeKeys.exceptions(org), mine, filters] as const,
  caseHistory: (org: string, id: string, page: number) => [...bridgeKeys.exceptions(org), "history", id, page] as const,
  shipment: (org: string, id: string) => [...bridgeKeys.all(org), "shipment", id] as const,
  invoice: (org: string, kind: "sale" | "purchase", id: string) => [...bridgeKeys.all(org), kind, id] as const,
  status: (org: string, page: number, historyPage = 0, batchOnly = false) =>
    [...bridgeKeys.all(org), "status", page, historyPage, batchOnly] as const,
  comparison: (org: string, period: string) => [...bridgeKeys.all(org), "reconciliation", period] as const,
  closingSource: (org: string, period: string, metric: string, page: number) =>
    [...bridgeKeys.comparison(org, period), "source", metric, page] as const,
  journal: (org: string, period: string, metric: string, page: number) =>
    [...bridgeKeys.comparison(org, period), metric, page] as const,
  catalogs: (org: string) => [...bridgeKeys.all(org), "catalogs"] as const,
  detail: (org: string, id: string) => [...bridgeKeys.all(org), "detail", id] as const,
  preview: (org: string, cutoff: string, month: string) =>
    [...bridgeKeys.all(org), "history-preview", cutoff, month] as const,
};
