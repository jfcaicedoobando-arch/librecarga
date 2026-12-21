type CssBytes = Record<"raw" | "gzip" | "brotli", number>;
type CssReport = {
  files: Array<CssBytes & { file: string; sha256: string }>;
  total: CssBytes;
};

export function measureCss(distDir: string): CssReport;
export function checkCssBudget(report: CssReport, budgets: CssBytes): string[];
export function readCssBudget(): CssBytes;
