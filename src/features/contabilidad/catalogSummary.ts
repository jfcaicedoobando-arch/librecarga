import type { Catalog } from "./bridge";

/** React Query reutiliza el resumen mientras no cambie el catálogo de la organización. */
export function catalogSummary({ accounts, parties, segments, mappings }: Catalog) {
  const byAccount = new Map(accounts.map((account) => [account.id, account]));
  const bySegment = new Map(segments.map((segment) => [segment.id, segment]));
  return {
    accounts: accounts.length,
    parties: parties.length,
    segments: segments.length,
    mappings: mappings.map(({ key, account_id, segment_id }) => ({
      key,
      target: account_id ? byAccount.get(account_id) : segment_id ? bySegment.get(segment_id) : undefined,
    })),
  };
}
