import { A, uid, account, journal } from "./fixtures.mjs";
export const capture = uid(9001),
  bookId = uid(9002),
  original = uid(9003),
  bankId = uid(9004),
  capital = uid(9005);
export const draft = {
  book: "reconstructed",
  bookId,
  generation: 1,
  revision: 3,
  year: 2026,
  fromPeriod: 11,
  toPeriod: 11,
};
export function rebuilt(owner, opening = "0") {
  return (
    account("historical", "001", "Histórico", "ACTIVO", { sat: "102.01" }) +
    journal("HIST", 4, "2026-11-07", "Partida original", [
      ["historical", 32000],
      ["capital", -32000],
    ]) +
    `INSERT INTO rebuild_access(company_id,fiscal_year,actor,permission) VALUES('${A}',2026,'${owner}','review');
    INSERT INTO rebuild_runs(id,company_id,fiscal_year,captured_by,source_digest,source_catalog,revision)
    VALUES('${capture}','${A}',2026,'${owner}',repeat('a',64),
      '{"accounts":[{"id":"historical","type":"ACTIVO","level":1},{"id":"capital","type":"CAPITAL","level":1}]}',3);
    INSERT INTO rebuild_books(id,run_id,kind) VALUES('${original}','${capture}','snapshot'),('${bookId}','${capture}','draft');
    INSERT INTO rebuild_accounts(id,book_id,source_id,code,name,currency,nature,sat_group,postable,is_bank,opening)
      VALUES('${bankId}','${bookId}','historical','001','Banco en simulación','MXN','DEUDORA','102.01',true,true,${opening}),
      ('${capital}','${bookId}','capital','301.01','Capital','MXN','ACREEDORA','301.01',true,false,0);
    INSERT INTO rebuild_journals(book_id,source_id,period,original)
      SELECT '${bookId}',id,periodo,to_jsonb(p)-ARRAY['created_at','updated_at'] FROM polizas p WHERE id='HIST';
    INSERT INTO rebuild_lines(book_id,journal_id,source_id,account_id,debit,credit,original)
      SELECT '${bookId}','HIST','draft-'||m.id,CASE WHEN m.account_id='historical' THEN '${bankId}' ELSE '${capital}' END::uuid,
        CASE WHEN m.cargo>0 THEN 555 ELSE 0 END,CASE WHEN m.abono>0 THEN 555 ELSE 0 END,to_jsonb(m)-ARRAY['created_at','updated_at']
        FROM poliza_movements m WHERE m.poliza_id='HIST';
    INSERT INTO rebuild_years(run_id,owner_id,enabled,generation,active_book,last_seal)
      VALUES('${capture}','${owner}',true,1,'${bookId}',repeat('a',64));`
  );
}
export function candidates() {
  return `INSERT INTO rebuild_accounts(id,book_id,source_id,code,name,currency,nature,sat_group,postable,is_bank,opening)
    VALUES('${uid(9090)}','${original}','historical','001','Histórico de banco','MXN','DEUDORA','102.01',true,true,0);
    INSERT INTO rebuild_journals(book_id,source_id,period,original)
      SELECT '${original}','H-'||i,11,'{"fecha":"2026-11-01","review_status":"APROBADA"}'::jsonb FROM generate_series(1,101)i;
    INSERT INTO rebuild_lines(book_id,journal_id,source_id,account_id,debit,credit,original)
      SELECT '${original}','H-'||i,'M-'||i,'${uid(9090)}',i,0,'{}' FROM generate_series(1,101)i;`;
}
