import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cuenta, id, base } from "./handler.fixture.ts";
import { cotejo } from "./cotejo.ts";
import { remesa } from "./remesa.ts";

Deno.test("Un borrador contable requiere identificación y no acepta configuración del servidor",()=>{
  const banco = {vista:"banco",libro:"reconstruido",cuenta,mes:"2026-04"};
  assert(!cotejo.schema.safeParse(banco).success);
  assert(cotejo.schema.safeParse({...banco,idLibro:id}).success);
  assert(!cotejo.schema.safeParse({...banco,idLibro:id,libro:"tradicional"}).success);
  assert(!cotejo.schema.safeParse({...banco,idLibro:id,company:"otra"}).success);
});

Deno.test("Un acuse pendiente de contabilizar sí acredita recepción y conserva la tasa textual",()=>{
  const fecha = "2026-04-30";
  const r = cotejo.salida({
    consulta:{vista:"eventos",inicio:fecha,fin:fecha},estado:"paused",suspendido:false,interno:{org:cuenta},
    corte:fecha,zonaHoraria:"America/Mexico_City",total:1,siguienteCursor:null,resumen:{ventanas:1,paginas:1},
    filas:[{evento:id,version:"7",tipo:"sale",cola:"pending",intentos:1,fecha,fechaPreparada:fecha,
      moneda:"USD",importe:"40",polizaAcusada:null,tcPreparado:17,tcVigente:17,discrepanciaTc:false}],
    destino:[{eventId:id,version:"7",status:"pending",journalId:null,effectiveDate:fecha,kind:"sale",rate:"17.00"}],
  },base);
  assert(!JSON.stringify(r).includes(cuenta));
  assert(Array.isArray(r.filas));
  assertEquals(r.filas[0].acuseFaltante,false);
  assertEquals(r.filas[0].tcDestino,"17.00");
});

Deno.test("Las remesas admiten centavos exactos y descartan cantidades inválidas",()=>{
  const entrada = (importe:number)=>({cuenta,depositos:[{linea:id,statementId:id,version:1,partidas:[{movimiento:id,importe}]}]});
  assert(remesa.schema.safeParse(entrada(19.99)).success);
  for (const cantidad of [-1,0,0.001,1.001,Infinity]) assert(!remesa.schema.safeParse(entrada(cantidad)).success);
});
