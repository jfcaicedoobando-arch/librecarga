import { z } from "npm:zod@4.6.7";
import { type Cliente, type Expediente, exigir, type Resumen, type Vista } from "./contrato.ts";
import { abrir, centavos, clave, iva16, solo, todos, traslado, uno } from "./xml.ts";

function cabecera(xml: string, banco: Expediente, ambiente: string) {
  const datos = abrir(xml, ambiente);
  const { r, emisor, receptor: c } = datos;
  const nota = r.TipoDeComprobante === "E";
  exigir(r.Moneda === "MXN" && emisor === banco.emisor && (!r.TipoCambio || /^1(?:\.0+)?$/.test(r.TipoCambio)));
  exigir(!r.Descuento || centavos(r.Descuento) === 0);
  const fecha = r.Fecha?.slice(0, 10);
  exigir(z.iso.date().safeParse(fecha).success && fecha <= banco.fecha);
  exigir(c.Nombre?.trim() && /^\d{3}$/.test(c.RegimenFiscalReceptor) && /^\d{5}$/.test(c.DomicilioFiscalReceptor));
  const perfil = { nombre: c.Nombre.trim(), rfc: c.Rfc, regimen: c.RegimenFiscalReceptor, cp: c.DomicilioFiscalReceptor };
  return { ...datos, fecha, perfil, nota };
}

function leerOrigen(xml: string, banco: Expediente, ambiente: string) {
  const { raiz, r, uuid, receptor: c, fecha, perfil, nota } = cabecera(xml, banco, ambiente);
  const base = centavos(r.SubTotal), monto = centavos(r.Total), iva = monto - base;
  exigir(base > 0 && iva > 0);
  traslado(raiz, "", base, iva);
  const conceptos = todos(uno(raiz, "Conceptos"), "Concepto");
  exigir(conceptos.length > 0 && conceptos.every(i => i.a.ObjetoImp === "02"));
  let factura: string | null = null;
  if (nota) {
    const grupo = uno(raiz, "CfdiRelacionados");
    exigir(r.MetodoPago === "PUE" && grupo.a.TipoRelacion === "01" && c.UsoCFDI === "G02");
    factura = clave(uno(grupo, "CfdiRelacionado").a.UUID);
    solo(grupo, "CfdiRelacionado");
  } else {
    exigir(r.TipoDeComprobante === "I" && r.MetodoPago === "PPD" && r.FormaPago === "99" && !r.Serie
      && /^[1-9]\d{0,8}$/.test(r.Folio) && !todos(raiz, "CfdiRelacionados").length);
  }
  solo(raiz, "Emisor", "Receptor", "Conceptos", "Impuestos", "Complemento", "CfdiRelacionados");
  return { xml, uuid, perfil, folio: r.Folio, fecha, monto, base, iva, factura };
}

export function originales(xmls: string[], banco: Expediente, ambiente: string) {
  let bytes = 0;
  const docs = xmls.map(xml => {
    const longitud = new TextEncoder().encode(xml).length;
    bytes += longitud;
    exigir(longitud <= 262144 && bytes <= 1048576, "DATOS");
    return leerOrigen(xml, banco, ambiente);
  }).sort((a, b) => a.uuid.localeCompare(b.uuid));
  exigir(new Set(docs.map(d => d.uuid)).size === docs.length);
  const perfil = docs[0].perfil;
  exigir(docs.every(d => JSON.stringify(d.perfil) === JSON.stringify(perfil)), "CLIENTE");
  return docs;
}

export function repartir(docs: ReturnType<typeof originales>, banco: Expediente, cliente: Cliente): Vista {
  const ingresos = docs.filter(d => !d.factura);
  exigir(ingresos.length >= 2 && ingresos.length <= 10 && new Set(ingresos.map(i => i.folio)).size === ingresos.length);
  const notas: Resumen["notas"] = [];
  for (const n of docs) {
    if (!n.factura) continue;
    const f = ingresos.find(i => i.uuid === n.factura);
    exigir(f && n.fecha >= f.fecha && !notas.some(x => x.factura === f.uuid));
    notas.push({ uuid: n.uuid, factura: f.uuid, importe: n.monto / 100, fecha: n.fecha });
  }
  let neto = 0, sumaBase = 0, sumaIva = 0;
  const facturas = ingresos.sort((a, b) => Number(a.folio) - Number(b.folio)).map(i => {
    const nc = docs.find(d => d.factura === i.uuid);
    const credito = nc?.monto ?? 0, aplicado = i.monto - credito;
    const base = i.base - (nc?.base ?? 0), iva = i.iva - (nc?.iva ?? 0);
    exigir(aplicado > 0 && base > 0 && iva > 0 && base + iva === aplicado && iva16(base) === iva);
    sumaBase += base; sumaIva += iva; neto += aplicado;
    return { uuid: i.uuid, folio: i.folio, fecha: i.fecha, original: i.monto / 100,
      credito: credito / 100, aplicado: aplicado / 100, base: base / 100, iva: iva / 100, saldo: 0 as const };
  });
  exigir(neto / 100 === banco.importe && iva16(sumaBase) === sumaIva, "CAMBIO");
  const { movimiento, fecha, importe, emisor } = banco;
  return {
    cliente, resumen: { movimiento, fecha, importe, moneda: "MXN", emisor, receptor: cliente.rfc, cliente: cliente.id, facturas, notas },
    documentos: docs.map(d => ({ xml: d.xml, uuid: d.uuid, total: d.monto / 100 })),
  };
}
