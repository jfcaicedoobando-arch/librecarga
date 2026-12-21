// Después de local-foreign.mjs. Los intentos inválidos no alteran la propuesta aprobada.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { address, call, fixture, login } from "./local-fixtures.mjs";
import { assertLocalDocker, docker, net, sql } from "./local-docker.mjs";
import { jwt } from "./local-config.mjs";
import { treasuryChecks } from "./local-capabilities.mjs";

assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const { org, company } = fixture;
const source = "83380000-0000-4000-8000-000000000827";
const read = () => sql("lp", "SELECT jsonb_build_array((SELECT count(*) FROM lc_proposals)," +
  "(SELECT count(*) FROM lc_pdf_files),(SELECT count(*) FROM storage.objects WHERE bucket_id='librecarga-pdf')," +
  "(SELECT count(*) FROM cfdi_documents),(SELECT count(*) FROM polizas),(SELECT count(*) FROM poliza_movements))");
const before = read();
const ev = JSON.parse(sql("lc", "SELECT jsonb_build_object('org',org,'id',id,'kind',kind,'source',source," +
  "'version',version,'data',payload) FROM lp_outbox WHERE status='approved' AND org='" + org +
  "' AND source='" + source + "' AND kind='purchase' ORDER BY version DESC LIMIT 1"));
assert.match(ev.data.support, /^sha256:[0-9a-f]{64}$/);
assert.ok(!Object.keys(ev.data).some(k => k.startsWith("_") || /pdf|xml|url/i.test(k)));
const token = sql("lc", "SELECT credential FROM lp_connections WHERE state='active' AND org='" + org + "'");
const session = await login("lp", "lp-contador");
const storage = address("lp") + "/storage/v1/object/";
const key = "librecarga-pdf/" + org + "/" + ev.data.support.slice(7) + ".pdf";
const headers = { apikey: jwt("anon"), Authorization: "Bearer " + session.access_token };
const original = await fetch(storage + key, { headers });
assert.ok(original.ok);
const bytes = Buffer.from(await original.arrayBuffer());
const support = b => "sha256:" + createHash("sha256").update(b).digest("hex");
assert.equal(support(bytes), ev.data.support);
assert.ok(!(await fetch(storage + "public/" + key)).ok);
assert.ok(!(await fetch(storage + key, { headers: { apikey: jwt("anon"), Authorization: "Bearer " + jwt("anon") } })).ok);
const changed = Buffer.from(bytes);
changed[55] ^= 1;
async function send(event, data = bytes, mime = "application/pdf", auth = token) {
  const form = new FormData();
  form.set("event", JSON.stringify(event));
  form.set("pdf", new Blob([data], { type: mime }), "sin-ruta.pdf");
  const result = await fetch(address("lp") + "/functions/v1/librecarga/v1/events", {
    method: "POST", body: form, headers: { Authorization: "Bearer " + auth }, signal: AbortSignal.timeout(30000),
  });
  return { status: result.status, body: await result.json() };
}
assert.equal((await send(ev, bytes, "application/pdf", "no-valido")).status, 401);
assert.equal((await send({ ...ev, org: fixture.otherOrg })).status, 422);
assert.equal((await send({ ...ev, kind: "sale" })).status, 422);
assert.equal((await send(ev, bytes, "text/plain")).status, 422);
assert.equal((await send(ev, changed)).status, 422);
const invalid = Buffer.from("Documento plano sin formato PDF");
assert.equal((await send({ ...ev, data: { ...ev.data, support: support(invalid) } }, invalid)).status, 422);
assert.equal((await send({ ...ev, data: { ...ev.data, support: support(changed) } }, changed)).status, 409);
assert.equal((await call("lp", "/functions/v1/librecarga/v1/events", { method: "POST", body: ev, token })).status, 422);
const [first, second] = await Promise.all([send(ev), send(ev)]);
assert.equal(first.status, 200);
assert.equal(first.body.status, "approved");
assert.deepEqual(first, second);
assert.equal(first.body.poliza_id, sql("lc", "SELECT poliza_id FROM lp_outbox WHERE id='" + ev.id + "'"));

// El usuario no puede sustituir el PDF incluso si conoce su ruta y puede descargarlo.
const overwrite = await fetch(storage + key, {
  method: "PUT", headers: { ...headers, "Content-Type": "application/pdf" }, body: bytes,
});
assert.equal(overwrite.ok, false);
const other = await login("lp", "lp-owner-b");
const reference = await call("lp", "/rest/v1/rpc/lc_pdf", {
  method: "POST", token: other.access_token, body: { p_company: company, p_event: ev.id },
});
assert.ok(!reference.data || reference.status >= 400);
assert.equal(read(), before);

// El control del servidor también aplica al invocar la RPC directamente. Sin efectos permanentes.
sql("lp", `BEGIN;
DO $test$
DECLARE
  p public.lc_proposals;
  doc jsonb;
  token_hash_v text;
  different uuid := gen_random_uuid();
  event jsonb;
  header jsonb;
  blocked boolean := false;
BEGIN
  SELECT * INTO STRICT p FROM public.lc_proposals WHERE id='${ev.id}' AND status='approved';
  SELECT l.token_hash INTO STRICT token_hash_v FROM public.lc_links l WHERE l.company_id=p.company_id;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p.reviewed_by,'role','authenticated')::text,true);
  SELECT to_jsonb(d)||jsonb_build_object('third_party_id',f.third_party_id) INTO STRICT doc
    FROM public.lc_pdf_files f JOIN public.cfdi_documents d ON d.id=f.document_id WHERE f.event_id=p.id;
  event := jsonb_build_object('id',different,'org','${org}','kind',p.kind,'source',gen_random_uuid(),
                               'version',1,'data',p.data);
  BEGIN
    PERFORM public.lc_receive(token_hash_v,jsonb_set(event,'{data,support}',to_jsonb('sha256:'||repeat('0',64))));
  EXCEPTION WHEN raise_exception THEN blocked:=SQLERRM='LC_PDF_REQUIRED'; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Falta de respaldo aceptada'; END IF;
  PERFORM public.lc_receive(token_hash_v,event);
  header:=jsonb_build_object('tipo','DIARIO','fecha',p.data->>'date');
  blocked:=false;
  BEGIN
    PERFORM public.lc_review(p.company_id,different,'approve',NULL,header,'[]',doc||'{"third_party_id":"sin-proveedor"}');
  EXCEPTION WHEN raise_exception THEN blocked:=SQLERRM='${treasuryChecks ? "LC_FOREIGN_IDENTITY" : "LC_FOREIGN_SUPPLIER"}'; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Proveedor ajeno aceptado'; END IF;
  blocked:=false;
  BEGIN
    PERFORM public.lc_review(p.company_id,different,'approve',NULL,header,'[]',doc);
  EXCEPTION WHEN raise_exception THEN blocked:=SQLERRM='${treasuryChecks ? "LC_FOREIGN_DUPLICATE" : "LC_ALREADY_POSTED"}'; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Segunda contabilización aceptada'; END IF;

  -- La desactivación detiene la aprobación y la entrega. El mismo contador
  -- aún puede recuperar el original de la póliza desde la Bóveda con RLS.
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c.user_id,'role','authenticated')::text,true)
    FROM public.companies c WHERE c.id=p.company_id;
  PERFORM public.lc_set_enabled(p.company_id,false);
  blocked:=false;
  BEGIN
    PERFORM public.lc_receive(token_hash_v,event);
  EXCEPTION WHEN raise_exception THEN blocked:=SQLERRM='LC_NOT_CONNECTED'; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Recepción activa después de desactivar'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p.reviewed_by,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  blocked:=false;
  BEGIN
    PERFORM public.lc_review(p.company_id,different,'approve',NULL,header,'[]',doc);
  EXCEPTION WHEN raise_exception THEN blocked:=SQLERRM='LC_NOT_CONNECTED'; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Aprobación activa después de desactivar'; END IF;
  IF EXISTS (SELECT FROM public.lc_proposals WHERE company_id=p.company_id)
    OR EXISTS (SELECT FROM public.lc_mappings WHERE company_id=p.company_id)
    OR EXISTS (SELECT FROM public.lc_links WHERE company_id=p.company_id)
    THEN RAISE EXCEPTION 'La bandeja sigue visible después de desactivar'; END IF;
  IF NOT EXISTS (SELECT FROM public.polizas WHERE id=p.poliza_id AND company_id=p.company_id)
    OR NOT EXISTS (SELECT FROM storage.objects o WHERE o.bucket_id='librecarga-pdf'
      AND o.name=public.lc_pdf(p.company_id,NULL,doc->>'id'))
    THEN RAISE EXCEPTION 'La desactivación ocultó la póliza o el original de la Bóveda'; END IF;
END $test$;
ROLLBACK;`);
assert.equal(read(), before);
console.log("PDF extranjero verificado, acceso privado, proveedor y folio, integridad y duplicados concurrentes.");
