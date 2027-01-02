type FalloCuota = { error: "MCP_LIMITE"; retry_after?: number };

export function falloCuota(r: {
  data?: Record<string, unknown> | null;
  error?: unknown;
  retry_after?: number;
}): FalloCuota | undefined {
  if ((r.error ?? r.data?.error) !== "MCP_LIMITE") return;
  const segundos = r.retry_after ?? r.data?.retry_after;
  if (typeof segundos === "number" && Number.isSafeInteger(segundos) && segundos > 0) {
    return { error: "MCP_LIMITE", retry_after: segundos };
  }
  return { error: "MCP_LIMITE" };
}
