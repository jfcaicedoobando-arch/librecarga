import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { caso } from "./cases.mjs";
import { sembrar } from "./seed.mjs";
import { escenario } from "./flow.mjs";
import { sql } from "../local-docker.mjs";

// Etiquetas, folios, importes y fechas ficticios. Se reproducen las cardinalidades
// del cotejo y dos remesas. Nunca se usa un dato, UUID o enlace operativo.
function patrones(fecha) {
  const banco=randomUUID(), casos=[];
  const grupos=[
    ["fecha"],["omitido","tasa","omitido"],Array(6).fill("mixto"),
    ["mixto"],["omitido"],["omitido"],["tasa"],["tasa"],["tasa"],
  ];
  for (const [k,tipos] of grupos.entries()){
    const linea=randomUUID();
    const pagos=tipos.map(modo=>caso(modo,fecha));
    const deposito=pagos.reduce((s,t)=>s+t.monto,0);
    for (const [i,pago] of pagos.entries()) {
      casos.push({...pago,copia:casos.length+1,remesa:k+1,partida:i+1,banco,linea,deposito});
    }
  }
  return casos;
}

function arqueo(cuenta) {
  const datos=JSON.parse(sql("lc",`SELECT json_build_object(
    'movimientos',(SELECT count(*) FROM bbva_movimientos WHERE cuenta_bancaria_id='${cuenta}' AND deleted_at IS NULL),
    'cobros',(SELECT count(*) FROM pagos_factura WHERE cuenta_bancaria_id='${cuenta}' AND deleted_at IS NULL),
    'saldo',saldo_cuenta_bancaria('${cuenta}'),
    'evidencias',(SELECT json_agg(json_build_array(id,importe,asignado,partidas) ORDER BY id)
      FROM (SELECT e.id,e.importe,sum(a.importe) asignado,count(a.id) partidas FROM banco_evidencias e
        JOIN banco_aplicaciones a ON a.evidencia_id=e.id AND a.reverso IS NULL
        WHERE e.cuenta_id='${cuenta}' GROUP BY e.id,e.importe) z))`));
  assert.equal(datos.movimientos,16);
  assert.equal(datos.cobros,16);
  assert.deepEqual(datos.evidencias.map(x=>x[3]).sort(),[1,1,1,1,1,1,1,3,6]);
  for(const [,importe,asignado] of datos.evidencias) assert.equal(asignado,importe);
  return datos;
}

export async function cohorte(entorno) {
  const {a,report,pac}=entorno;
  const casos=patrones(a.fecha);
  for(const c of casos) await sembrar(c,a.actor);
  const cuenta=casos[0].banco;
  report.inicial=arqueo(cuenta);
  for(const c of casos){
    console.log("Copia",c.copia,"de",casos.length);
    await escenario(entorno,c.modo,c.copia%2?"directo":"mcp",c);
    assert.deepEqual(pac.errors,[]);
  }
  report.final=arqueo(cuenta);
  assert.deepEqual(report.inicial,report.final);
  assert.equal(report.casos.filter(c=>c.estado==="finalizada"&&c.intentos===1&&c.cancelaciones===1&&c.acuse).length,15);
  assert.equal(report.casos.filter(c=>c.estado==="sin_intento"&&c.intentos===0&&c.cancelaciones===0).length,1);
}

// Misma distribución de incidencias que el grupo de auditoría. El primer
// recibo se consulta desde una cuenta sin ese origen. El segundo tiene una
// fecha de XML diferente. Todas las cuentas e identidades son ficticias.
export async function antesDelVinculo({a,lc,report}) {
  const cuenta=randomUUID();
  const casos=Array.from({length:16},(_,i)=>({
    ...caso(i>=13?"tasa":"omitido",a.fecha),sinVinculo:true,banco:i===0?randomUUID():cuenta,
  }));
  const fechaXml=sql("lc","SELECT fecha_negocio_mx()-3");
  casos[1].xmlFactura=casos[1].xmlFactura.replace(a.fecha+"T08",fechaXml+"T08");
  for(const c of casos) await sembrar(c,a.actor);
  const previo=c=>lc("lc_previsualizar_sustitucion_rep",{cuenta,original:c.original});
  await assert.rejects(previo(casos[0]),/origen del cobro/i);
  await assert.rejects(previo(casos[1]),/fecha de emisión/i);
  for(const c of casos.slice(2)) {
    const v=await previo(c);
    assert.equal(v.bloqueo,"MCP_REP_BANCO");
    assert.equal(v.puedePreparar,false);
    assert.equal(v.conciliado,false);
    assert(v.fiscal.diferencias.includes("tipoCambio"));
    report.casos.push({bloqueo:v.bloqueo,iva:v.fiscal.diferencias.includes("iva")});
  }
  assert.equal(report.casos.length,14);
  assert.equal(report.casos.filter(x=>x.iva).length,11);
  assert.equal(report.pac.length,0);
  assert.equal(sql("lc",`SELECT count(*) FROM banco_aplicaciones a JOIN banco_evidencias e
    ON e.id=a.evidencia_id WHERE e.cuenta_id='${cuenta}'`),"0");
}
