// Ejecutado únicamente por Deno con acceso de red a dos puertos de loopback.
const gateway = Deno.env.get("SUPABASE_URL");
const local = globalThis.fetch;
const invoices = new Map();
const prefijo = "/v2/invoices/";
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.origin === gateway) return local(req, { redirect:"error" });
  if (url.origin !== "https://www.facturapi.io") throw Error("Salida externa prohibida");
  if (url.pathname === "/v2/organizations/me") {
    return Response.json({id:"TS9", legal:{ tax_id:"PCO010101AA1", tax_system:"601",address:{zip:"64000"}}});
  }
  if (req.method === "POST" && url.pathname === "/v2/invoices") {
    const data = await req.json();
    const rep = data.type === "P";
    const invoice = {
      ...data, id:crypto.randomUUID().replaceAll("-","").slice(0,24), uuid:crypto.randomUUID().toUpperCase(),
      status:"valid", folio_number:1 + invoices.size, series:rep ? "R" : "TS",
      currency:rep ? "XXX" : "MXN", total:rep ? 0 : data.type === "E" ? 116 : 1160,
    };
    invoices.set(invoice.id,invoice);
    return Response.json(invoice);
  }
  const [id,op] = url.pathname.slice(prefijo.length).split("/");
  const invoice = invoices.get(id);
  if (!url.pathname.startsWith(prefijo) || !invoice) throw Error("Solicitud inesperada al PAC " + url.pathname);
  if (op === "xml") {
    const xml = `<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Moneda="${invoice.currency}" Total="${invoice.total}">
      <cfdi:Receptor Rfc="EKU9003173C9" UsoCFDI="G03"/>
      <cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${invoice.uuid}"/></cfdi:Complemento>
    </cfdi:Comprobante>`;
    return new Response(xml,{headers:{"Content-Type":"application/xml"}});
  }
  if (op === "payment-summary") return Response.json({
    uuid:invoice.uuid, amount:580, last_balance:1160, currency:"MXN", installment:1,
    taxes:[{type:"IVA", rate:0.16, base:500, withholding:false}],
  });
  if (op === "cancellation_receipt") return new Response("<Acuse/>");
  if (req.method === "DELETE" && url.searchParams.get("motive") === "01" && invoices.has(url.searchParams.get("substitution"))) {
    invoice.status = "canceled";
    invoice.cancellation_status = "accepted";
  }
  return Response.json(invoice);
};
const handlers = new Map();
for (const fn of ["facturapi-emitir","facturapi-emitir-rep","facturapi-cancelar","facturapi-emitir-nota-credito","cxc-recordatorio-destinatario","cxc-recordatorio-confirmar","user-management"]) {
  handlers.set("/functions/v1/" + fn, (await import("./" + fn + ".mjs")).default);
}
Deno.serve({ hostname:"127.0.0.1", port:0, onListen:({port})=>console.error("PUENTE_LISTO "+port) },
  req => handlers.get(new URL(req.url).pathname)?.(req) ?? new Response(null,{status:404}));
