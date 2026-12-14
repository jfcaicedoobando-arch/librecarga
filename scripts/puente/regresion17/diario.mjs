import { assert, log, lp, out } from "./lib.mjs";
const current =
  `SELECT id,poliza_id INTO STRICT ev,pol FROM lc_proposals WHERE company_id=c AND data->>'reference'='PC-FOREIGN-827' AND status='approved' AND data->>'state'='active' LIMIT 1;`;
const view = (key) =>
  out(
    key,
    `(SELECT json_build_object('estado',e.status,'vigente',lc_posted(c,e.poliza_id,NULL),
 'cxp',lc_balances(c,period_end)->'cxp','costos',lc_balances(c,period_end)->'costs',
 'asiento',(SELECT review_status FROM polizas WHERE id=pol),
 'expedientes',(SELECT count(*) FROM lc_shipments s JOIN poliza_movements m ON m.id=s.movement_id WHERE m.poliza_id=pol),
 'divisas',(SELECT count(*) FROM lc_foreign_currency f JOIN poliza_movements m ON m.id=f.movement_id WHERE m.poliza_id=pol),
 'acuses',(SELECT count(*) FROM lc_changes WHERE event_id=ev),'origen',(select origin from polizas where id=pol),'job',(select system_job_key IS NOT NULL from polizas where id=pol),'folio',(SELECT count(*) FROM cfdi_documents WHERE poliza_id=pol))
 FROM lc_proposals e WHERE e.id=ev)`,
  );
const edit =
  `SELECT jsonb_build_object('id',id,'concepto',concepto||' nota','fecha',fecha,'ejercicio',ejercicio,'periodo',periodo,'tipo',tipo,
 'origin',origin,'reviewStatus',review_status,'systemJobKey',system_job_key,'folio',folio) INTO h FROM polizas WHERE id=pol;
 SELECT jsonb_agg(jsonb_build_object('id',id,'cargo',cargo,'abono',abono,'cargoMe',cargo_me,'abonoMe',abono_me,
 'tipoCambio',tipo_cambio,'accountId',account_id,'accountCode',account_code,'accountName',account_name,
 'concepto',concepto,'businessSegmentId',business_segment_id,'referencia',referencia,'cfdiUuid',cfdi_uuid)) INTO rows0 FROM poliza_movements WHERE poliza_id=pol;
 SELECT array_agg(id) INTO docs FROM cfdi_documents WHERE poliza_id=pol;
 SET LOCAL ROLE authenticated;
 PERFORM public.upsert_poliza_atomic(c,h,rows0,ARRAY[]::text[],docs);
 RESET ROLE;`;
const standard = edit.replace(
  "PERFORM public.upsert_poliza_atomic(c,h,rows0,ARRAY[]::text[],docs);",
  `PERFORM public.upsert_poliza_atomic(c, (h-'origin'-'reviewStatus'-'systemJobKey')||jsonb_build_object('cfdiUuid',(select cfdi_uuid from polizas where id=pol)),rows0,ARRAY(SELECT cfdi_uuid FROM poliza_cfdis WHERE poliza_id=pol));`,
);
for (
  const [name, sql] of [
    ["BORRAR", "SET LOCAL ROLE authenticated;PERFORM public.delete_poliza_atomic(c,pol); RESET ROLE;"],
    ["EDITAR", standard],
    ["CONTROL-PRESERVAR", edit],
    ["BORRADOR", edit.replace("'reviewStatus',review_status", "'reviewStatus','BORRADOR'")],
    ["GASTOS", "UPDATE accounts SET type='GASTOS' WHERE id='pc_costo_ext827' AND company_id=c;"],
    [
      "CLASIFICAR",
      "SET LOCAL ROLE authenticated; UPDATE accounts SET is_affectable=false WHERE id='pc_cxp_ext827' AND company_id=c; RESET ROLE;",
    ],
  ]
) {
  const result = lp(
    `${current} ${view("antes")}
 BEGIN ${sql} EXCEPTION WHEN OTHERS THEN RESET ROLE; INSERT INTO results VALUES('error',to_jsonb(SQLERRM)); END;
 ${view("despues")}
 ${out("rentabilidad", "(select sum(costs) from lc_profit where company_id=c and periodo=11)")}`,
    "",
    "h jsonb; rows0 jsonb;docs text[];",
  );
  if (name === "CLASIFICAR") assert.equal(result.error, undefined);
  else if (name === "GASTOS") assert.match(result.error, /ACCOUNT_HAS_MOVEMENTS/);
  else assert.equal(result.error, "LC_JOURNAL_LINKED");
  assert.deepEqual(result.despues, result.antes);
  assert.equal(result.rentabilidad, result.antes.costos);
  log("A01/A02/A16", { name, conservada: true });
}
const changed = lp(
  current + view("antes") + `
 SELECT concepto INTO old_text FROM polizas WHERE id=pol;
 SET LOCAL ROLE authenticated;
 PERFORM lc_change_concept(c,pol,old_text,'Prueba de edición descriptiva');
 PERFORM lc_change_concept(c,pol,old_text,'Prueba de edición descriptiva');
 BEGIN
   PERFORM lc_change_concept(c,pol,old_text,'Edición con datos vencidos');
   RAISE EXCEPTION 'Sobrescribió otra edición';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_CONCEPT_CHANGED' THEN RAISE; END IF; END;
 RESET ROLE;
 INSERT INTO period_locks(company_id,ejercicio,periodo,is_locked) VALUES(c,2026,11,true)
   ON CONFLICT(company_id,ejercicio,periodo) DO UPDATE SET is_locked=true;
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM lc_change_concept(c,pol,'Prueba de edición descriptiva','Cambio fuera de periodo');
   RAISE EXCEPTION 'Se alteró el texto en periodo cerrado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PERIOD_LOCKED' THEN RAISE; END IF; END;
 BEGIN
   PERFORM lc_change_concept('pc_empresa_b',pol,'Prueba de edición descriptiva','Cruce de empresas');
   RAISE EXCEPTION 'Se alteró el texto de otra empresa';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT IN ('LC_FORBIDDEN','LC_JOURNAL_OUTDATED') THEN RAISE; END IF; END;
 RESET ROLE;
` + view("despues") +
    out("auditoria", "(SELECT count(*) FROM lc_concept_log WHERE poliza_id=pol AND actor=auth.uid())") +
    out("texto", "(SELECT concepto FROM polizas WHERE id=pol)") +
    out("costo", "(SELECT sum(costs) FROM lc_profit WHERE company_id=c AND periodo=11)"),
  "",
  "old_text text;",
);
assert.equal(changed.texto, "Prueba de edición descriptiva");
assert.equal(changed.auditoria, 1);
assert.deepEqual(changed.despues, changed.antes);
assert.equal(changed.costo, 41567.66);
log("A02", { edicion: changed.texto, divisas: changed.despues.divisas, expedientes: changed.despues.expedientes });
