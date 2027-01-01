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
  const base = Deno.env.get("LIBREPAQ_URL");
  if (base && request.method === "POST" && target.href === base+"/v1/reconciliation") {
    const args = await request.clone().json();
    if (Object.keys(args).sort().join(",")==="monthly,period" && args.monthly === true) {
      console.error("QA_RED corte");
      return original(request,{redirect:"error"});
    }
  }
  if (base && target.href===new URL("/functions/v1/mcp-librepaq",base).href && request.method==="POST") {
    const call = await request.clone().json();
    if (call.method==="tools/call" && ["lp_control_periodo","lp_estado_recepcion","lp_conciliacion_libro"].includes(call.params.name)) {
      console.error("QA_RED cotejo");
      return original(Deno.env.get("QA_RECEPTOR")+"/functions/v1/mcp-librepaq",{
        method:"POST",headers:request.headers,body:JSON.stringify(call),redirect:"error",
      });
    }
  }
  if (target.origin === db && request.method==="GET" &&
      ((base && target.pathname==="/rest/v1/lp_connections") ||
       (entry.endsWith("/librecarga.mjs") && target.pathname==="/rest/v1/lc_links"))) {
    console.error("QA_RED rpc");
    return original(request,{redirect:"error"});
  }
  if (target.origin === db && entry.endsWith("/librecarga.mjs") && request.method==="POST" &&
      target.pathname==="/rest/v1/rpc/lc_monthly_exchange" && (await request.clone().json()).p_origin===null) {
    console.error("QA_RED rpc");
    return original(request,{redirect:"error"});
  }
  // tools/list comprueba los permisos de la conexión. La preparación y las
  // decisiones nunca se habilitan en el laboratorio de lectura.
  const agrupado = target.pathname === "/rest/v1/rpc/rep_agrupado_mcp";
  if (db === "http://127.0.0.1:58431" && target.origin === db && entry.endsWith("/mcp-librecarga.mjs") &&
      request.method === "POST" && !target.search && (agrupado || target.pathname === "/rest/v1/rpc/mcp_operacion_embarque")) {
    const args = await request.clone().json();
    const campos = Object.keys(args).sort().join(",");
    const contexto = agrupado
      ? campos === "p_huella,p_perfil" && args.p_perfil === null &&
        typeof args.p_huella === "string" && /^[a-f0-9]{64}$/.test(args.p_huella)
      : campos === "p_accion,p_datos,p_huella,p_perfil" && args.p_accion === "contexto" && JSON.stringify(args.p_datos) === "{}";
    if (contexto) {
      console.error("QA_RED rpc");
      return original(request, { redirect: "error" });
    }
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
