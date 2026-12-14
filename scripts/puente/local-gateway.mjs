import http from "node:http";

const project = process.env.PUENTE_PROJECT;
if (!["lc", "lp"].includes(project)) throw new Error("Proyecto de prueba inválido");
let dropNextReceipt = false;
// La prueba de respuesta perdida corta sólo el acuse de un POST que ya persistió.
process.on("SIGUSR2", () => { if (project === "lp") dropNextReceipt=true; });
const routes = [
  ["/auth/v1", "auth", 9999], ["/rest/v1", "rest", 3000], ["/storage/v1", "storage", 5000],
  ["/functions/v1/" + (project === "lc" ? "librepaq-sync" : "librecarga"), "edge", 9000],
];
http.createServer((req, res) => {
  const url = new URL(req.url, "http://puente.local");
  if (url.pathname === "/health") return res.end("puente-local-" + project);
  const route = routes.find(([prefix]) => url.pathname === prefix || url.pathname.startsWith(prefix + "/"));
  if (!route) { res.writeHead(404); return res.end(); }
  const [prefix, svc, port] = route;
  const headers = { ...req.headers };
  if (svc === "rest" && !headers.authorization && headers.apikey) headers.authorization = "Bearer " + headers.apikey;
  const upstream = http.request({
    host: "pc-" + project + "-" + svc, port, method: req.method,
    path: (url.pathname.slice(prefix.length) || "/") + url.search, headers,
  }, r => {
    if (dropNextReceipt && req.method==="POST" && url.pathname.endsWith("/v1/events") && r.statusCode===200) {
      dropNextReceipt=false;
      r.resume(); r.once("end", () => res.destroy());
      return;
    }
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  upstream.on("error", () => { res.writeHead(503); res.end("Servicio local no disponible"); });
  req.pipe(upstream);
}).listen(8000, "0.0.0.0");
