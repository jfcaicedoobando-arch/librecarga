const [entry, origin] = Deno.args;
if (origin !== "http://127.0.0.1:58441") throw Error("Entorno no local");
const transport = fetch;
globalThis.fetch = (input, init) => {
  const req = new Request(input, init);
  if (req.url === "https://issuer.example.test/keys" && req.method === "GET")
    return Promise.resolve(Response.json(JSON.parse(Deno.env.get("QA_JWKS"))));
  if (new URL(req.url).origin === origin) return transport(req, { redirect: "error" });
  console.error("SALIDA_BLOQUEADA");
  throw Error("Destino no permitido");
};
await import(entry);
