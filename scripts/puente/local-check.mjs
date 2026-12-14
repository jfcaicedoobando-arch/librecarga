import assert from "node:assert/strict";
import { call } from "./local-fixtures.mjs";
import { docker, net, sql } from "./local-docker.mjs";

const base = process.argv.includes("--base");
assert.equal(docker(["network","inspect","--format","{{.Internal}}",net]).stdout.trim(),"true");
for (const key of ["lc","lp"]) {
  for (const service of ["db","auth","storage","rest","gateway",...(base ? [] : ["edge"])]) {
    const instance="pc-"+key+"-"+service;
    const json=docker(["container","inspect","--format","{{json .NetworkSettings.Networks}}",instance]).stdout;
    assert.deepEqual(Object.keys(JSON.parse(json)),[net],instance);
  }
  assert.equal(sql(key,"SELECT current_setting('server_version_num')::int/10000"),"17");
  assert.equal(sql(key,"SHOW cron.launch_active_jobs"),"off");
  assert.equal((await call(key,"/auth/v1/health")).status,200);
  assert.equal((await call(key,"/rest/v1/")).status,200);
  const expected=key==="lc" ? "public.lp_connections" : "public.lc_links";
  assert.equal(sql(key,"SELECT to_regclass('"+expected+"') IS NOT NULL"),base?"f":"t");
  console.log(key,"PG17, Auth, REST y red interna; migraciones verificadas:",sql(key,"SELECT count(*) FROM puente_test.migrations"));
}
