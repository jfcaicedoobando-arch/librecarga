import assert from "node:assert/strict";
import { address, call } from "./local-fixtures.mjs";
import { jwt } from "./local-config.mjs";

for (const key of ["lc","lp"]) {
  const token=jwt("service_role");
  const bucket="puente-objetos-qa";
  const headers={Authorization:"Bearer "+token,apikey:jwt("anon")};
  const existing=await call(key,"/storage/v1/bucket/"+bucket,{token});
  if(existing.status!==200) {
    const created=await call(key,"/storage/v1/bucket",{method:"POST",token,body:{id:bucket,name:bucket,public:false}});
    assert.equal(created.status,200,key+": crear bucket de prueba: "+JSON.stringify(created.data));
  }
  const url=address(key)+"/storage/v1/object/"+bucket+"/prueba.xml";
  const xml='<CFDIPrueba proyecto="'+key+'"/>';
  const put=await fetch(url,{method:"POST",headers:{...headers,"content-type":"application/xml","x-upsert":"true"},body:xml});
  assert.equal(put.status,200,key+": Storage "+(await put.text()).slice(0,160));
  const get=await fetch(url,{headers});
  assert.equal(get.status,200);assert.equal(await get.text(),xml);
  console.log(key,"Storage privado: escritura y relectura del XML sintético.");
}
