// Esta capa sólo existe en el proceso de Deno del laboratorio. El SDK sigue construyendo todas las solicitudes.
const [entry, db, simulator] = Deno.args;
const original = fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const route = new URL(request.url);
  if (route.origin === db) return original(request, { redirect: "error" });
  if (simulator && route.origin === "https://www.facturapi.io" && route.pathname.startsWith("/v2/invoices")) {
    const target = simulator + route.pathname + route.search;
    return original(target, {
      method: request.method, redirect: "error", signal: request.signal,
      body: request.body ? await request.text() : undefined,
      headers: { "content-type": "application/json" },
    });
  }
  console.error("SALIDA_BLOQUEADA");
  throw Error("Destino fuera del laboratorio");
};
await import(entry);
