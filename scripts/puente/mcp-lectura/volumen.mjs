import assert from "node:assert/strict";
import { conexion } from "./cliente.mjs";
import { persona } from "./semilla.mjs";
import { banco, cliente, foto, h1, h2, linea, org, otherOrg, otroCliente, uid } from "./semilla01.mjs";

// 50 días de 500 facturas y 10 estados de 500 movimientos por empresa.
// Todas las expectativas dependen de la posición, sin obtener IDs ni totales de la API.
const dia = i=>new Date(Date.UTC(2027,1,i+1)).toISOString().slice(0,10);
const documento = (b,j)=>3000+b*10+j;
const cuenta = (b,j)=>uid(3020+b*2+j%2);
const mes = j=>"2027-0"+(1+Math.floor(j/2));
const moneda = i=>i%2 ? "USD" : "MXN";
const centavos = s=>{
  assert.match(s,/^\d+(?:\.\d{1,2}0*)?$/);
  const [n,f=""] = s.split(".");
  return Number(n)*100+Number((f+"00").slice(0,2));
};
const base = b=>3000000+25000*b;
const empresas = [org,otherOrg];

async function preparar(ctx,b) {
  const admin = b ? ctx.otra : ctx.admin;
  const cuentas = [0,1].map(j=>`INSERT INTO public.cuentas_bancarias(
    id,organization_id,banco,alias,numero_cuenta,moneda,fecha_saldo_inicial)
    VALUES('${cuenta(b,j)}','${empresas[b]}','BBVA','Carga ${b} ${j}','50312162${b}${j}','${moneda(j)}','2026-01-01');`);
  const extractos = Array.from({length:10},(_,j)=>banco({admin},documento(b,j),mes(j),500,0,
    cuenta(b,j),"verified",(12345+100*b+j)/100));
  await foto(ctx,cuentas.join("\n")+extractos.join("\n")+`
    INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,
      moneda,total,subtotal,iva,estado,metodo_pago,ambiente)
    SELECT ('91681000-0000-4000-8000-'||lpad((${base(b)}+i)::text,12,'0'))::uuid,
      '${empresas[b]}','${b ? otroCliente : cliente}','Volumen','VOL-${b}-'||i,DATE '2027-02-01'+i/500,
      DATE '2027-02-01'+i/500+30,(CASE WHEN i%2=0 THEN 'MXN' ELSE 'USD' END)::public.moneda,
      (10000+${b}*100+i%500)/100.0,(10000+${b}*100+i%500)/100.0,0,'Borrador','PPD','sandbox'
      FROM generate_series(0,24999) i;`);
}

async function paginas(c,nombre,filtros,verificar) {
  let cursor,indice=0;
  for(let pagina=0;pagina<5;pagina++) {
    const r = await c.leer(nombre,cursor ? {...filtros,cursor} : filtros);
    assert.equal(r.total,500);
    assert.equal(r.filas.length,100);
    for(const f of r.filas) verificar(f,indice++,r);
    cursor = r.siguienteCursor;
    assert.equal(!!cursor,pagina<4);
  }
  assert.equal(indice,500);
}
async function empresa(ctx,b) {
  const lectores = [];
  for(let i=0;i<5;i++) {
    const actor = await persona("qa-vol-"+b+"-"+i,"contador",b ? "B" : "A");
    const c = await conexion(ctx,actor);
    await c.habilitar([h1,h2],b ? ctx.otra : ctx.admin);
    lectores.push(c);
  }
  const total = {lineas:0,facturas:0,bancoCentavos:{MXN:0,USD:0},facturasCentavos:{MXN:0,USD:0}};
  const inicio = ctx.informe.red.rpc;
  // En cada sesión se conservan la versión y el orden de las páginas.
  await Promise.all(lectores.map(async(c,k)=>{
    for(const j of [2*k,2*k+1]) {
      const importe = 12345+100*b+j;
      await paginas(c,h1,{cuenta:cuenta(b,j),mes:mes(j)},(f,i,r)=>{
        assert.equal(f.id,linea(documento(b,j),i+1));
        assert.equal(f.cuenta,cuenta(b,j));
        assert.equal(f.moneda,moneda(j));
        assert.equal(centavos(f.importe),importe);
        assert.equal(centavos(f.remanente),importe);
        assert.equal(centavos(r.resumen.remanentes[f.moneda]),importe*500);
        total.bancoCentavos[f.moneda]+=centavos(f.importe);
        total.lineas++;
      });
    }
    for(let j=k;j<50;j+=5) {
      await paginas(c,h2,{tipo:"borrador",inicio:dia(j),fin:dia(j)},(f,i)=>{
        assert.equal(f.id,uid(base(b)+j*500+i));
        assert.equal(f.fecha,dia(j));
        assert.equal(f.moneda,moneda(i));
        assert.equal(centavos(f.importe),10000+100*b+i);
        total.facturasCentavos[f.moneda]+=centavos(f.importe);
        total.facturas++;
      });
    }
  }));
  total.rpc = ctx.informe.red.rpc-inicio;
  assert.equal(total.lineas,5000);
  assert.equal(total.facturas,25000);
  for(const i of [0,1]) {
    assert.equal(total.bancoCentavos[moneda(i)],2500*(12345+100*b+4+i));
    assert.equal(total.facturasCentavos[moneda(i)],12500*(10000+100*b+249+i));
  }
  assert(total.rpc>=300 && total.rpc<=300*6,"Las llamadas deben crecer por página");
  for(const c of lectores) await c.revocar();
  return total;
}

export async function volumen(ctx) {
  await ctx.probar("R06",async()=>{
    await preparar(ctx,0);
    await preparar(ctx,1);
    await ctx.verificar.db.lc.unsafe("ANALYZE public.banco_evidencias; ANALYZE public.facturas;");
    const a = await empresa(ctx,0);
    const b = await empresa(ctx,1);
    return {a,b,paginas:600,lineas:a.lineas+b.lineas,facturas:a.facturas+b.facturas};
  });
}

export const mesCarga = {cuenta:cuenta(0,0),mes:mes(0)};
export const facturasCarga = {inicio:dia(0),fin:dia(0),tipo:"borrador"};
