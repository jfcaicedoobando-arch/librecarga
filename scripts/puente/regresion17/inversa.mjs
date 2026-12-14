import { assert, id, j, log, lp, out } from "./lib.mjs";
import { buildInversePolizaDraft } from "../../../../LibrePaq/src/shared/engine/poliza-productivity.ts";
const current =
  `SELECT id,poliza_id INTO STRICT ev,pol FROM lc_proposals WHERE company_id=c AND data->>'reference'='PC-FOREIGN-827' AND status='approved' AND data->>'state'='active' LIMIT 1;`;
const { original } = lp(
  current +
    out(
      "original",
      `(SELECT jsonb_build_object('companyId',company_id,'tipo',tipo,'fecha',fecha,'periodo',periodo,'id',id,'folio',folio,'concepto',concepto,'movements',
 (SELECT jsonb_agg(jsonb_build_object('accountId',account_id,'accountName',account_name,'accountCode',account_code,'cargo',cargo,'abono',abono,'cargoMe',cargo_me,'abonoMe',abono_me,'tipoCambio',tipo_cambio,'referencia',referencia,'concepto',concepto,'businessSegmentId',business_segment_id)) FROM poliza_movements WHERE poliza_id=pol))
 FROM polizas WHERE id=pol)`,
    ),
);
const { movements, ...h } = buildInversePolizaDraft(original, { fecha: "2026-11-30T12:00:00-06:00", periodo: 11 });
h.id = "pol_" + id();
h.ejercicio = 2026;
h.reversedPolizaId = original.id;
h.systemJobKey = "REVERSE:" + original.id;
const snapshot = (key) =>
  out(
    key,
    `(SELECT json_build_object('cxp',lc_balances(c,period_end)->'cxp','costos',lc_balances(c,period_end)->'costs',
 'rentabilidad',(select sum(costs) from lc_profit where company_id=c and periodo=11),
 'vigente',lc_posted(c,pol,NULL),'estado',status,'acuses',(SELECT count(*) FROM lc_changes WHERE event_id=ev),
 'inversa',(SELECT review_status FROM polizas WHERE id='${h.id}')) FROM lc_proposals WHERE id=ev)`,
  );
const data = lp(
  current + snapshot("antes") +
    `BEGIN SET LOCAL ROLE authenticated;PERFORM upsert_poliza_atomic(c,${j(h)},${
      j(movements)
    },ARRAY[]::text[]);RESET ROLE; RAISE EXCEPTION 'inversa directa aceptada'; EXCEPTION WHEN OTHERS THEN RESET ROLE; IF SQLERRM<>'LC_JOURNAL_LINKED' THEN RAISE; END IF; END;` +
    snapshot("despues"),
);
assert.deepEqual(data.antes, data.despues);
log("A01", { inversaManual: "bloqueada" });
