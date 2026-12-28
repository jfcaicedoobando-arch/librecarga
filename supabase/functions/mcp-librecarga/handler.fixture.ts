export const token = "lc_mcp_" + "a".repeat(64);
export const base = "http://127.0.0.1:5173";
export const id = "11111111-1111-4111-8111-111111111111";
export const cuenta = "22222222-2222-4222-8222-222222222222";

export function request(method: string, params: object = {}, options: Record<string, string> = {}, notify = false) {
  return new Request("http://localhost/mcp", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...options,
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, params, id: notify ? undefined : 1 }),
  });
}
