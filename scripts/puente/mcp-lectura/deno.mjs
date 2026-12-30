// Único transporte del proceso de prueba. No se modifica el entrypoint del MCP.
const [entry, db] = Deno.args;
const local = new Set(["http://127.0.0.1:58431","http://127.0.0.1:58441"]);
if (!local.has(db)) throw Error("Origen inválido");
const original = fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const target = new URL(request.url);
  if (target.href === "https://identidad.example.invalid/jwks" && request.method === "GET") {
    console.error("QA_RED jwks");
    return Response.json(JSON.parse(Deno.env.get("QA_CLAVES_PUBLICAS")));
  }
  if (target.origin === db && /^\/rest\/v1\/rpc\/(?:mcp_servicio|mcp_rep_contexto|mcp_oauth_servicio|erp27_mcp_call|erp27_mcp_oauth_call)$/.test(target.pathname)) {
    if (target.pathname.endsWith("/mcp_rep_contexto")) {
      const consulta = await request.clone().json();
      if (consulta.p_solicitud || consulta.p_cuenta || consulta.p_original) {
        console.error("QA_RED pac");
        throw Error("No se habilita la emisión");
      }
    }
    console.error("QA_RED rpc");
    return original(request, { redirect: "error" });
  }
  const tipo = target.host.includes("facturapi") ? "pac"
    : target.pathname.includes("mail") ? "correo"
    : target.pathname.includes("librepaq-sync") ? "puente" : "externa";
  console.error("QA_RED " + tipo);
  throw Error("Destino no permitido");
};
await import(entry);
