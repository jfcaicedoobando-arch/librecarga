import assert from "node:assert/strict";
import { text } from "node:stream/consumers";

// Se vuelve al menú del cobro ya actualizado. El navegador descarga el archivo real
// servido por la función desde Storage y lo compara con el acuse del PAC local.
export async function historial(b,c,nombre) {
  await b.page.getByRole("button",{name:"Más acciones del pago",exact:true}).first().click();
  await b.page.getByRole("menuitem",{name:"Historial del REP",exact:true}).click();
  await b.dialog.getByText("UUID original cancelado",{exact:true}).waitFor();
  await b.dialog.getByText("UUID vigente",{exact:true}).waitFor();
  const referencias=await b.dialog.locator("dd").allTextContents();
  assert.deepEqual(referencias.map(x=>x.toUpperCase()),[c.original,c.nuevo]);
  await b.dialog.getByText(/Tipo de cambio fiscal.*17\.00 MXN por USD/).waitFor();
  const iva=await b.dialog.getByText(/IVA trasladado/).innerText();
  assert.ok(iva.includes(c.iva.toFixed(2)+" USD"));
  assert.ok(iva.includes((17*c.iva).toFixed(2)));
  await b.capture(nombre+"-acuse");
  const [archivo]=await Promise.all([
    b.page.waitForEvent("download"),
    b.dialog.getByRole("button",{name:"Descargar acuse XML"}).click(),
  ]);
  assert.equal(archivo.suggestedFilename(),"Acuse_REP_"+c.original+".xml");
  assert.equal(await archivo.failure(),null);
  const xml=await text(await archivo.createReadStream());
  assert.equal(xml,"<Acuse><Folios><UUID>"+c.original+"</UUID></Folios></Acuse>");
}
