import { strict as assert } from "node:assert";
import { facturaUsd, pagoUsd, sustitutoXml } from "../_shared/repFiscal.fixture.ts";
import { nuevo, original } from "../_shared/repSustitucion.fixture.ts";
import type { SourceData } from "./contract.ts";
import { issuedRepIssue } from "./issuedRep.ts";

const data: SourceData = {
  state: "active", reference: "REP", date: "2026-09-02", paymentOn: pagoUsd.fecha_pago,
  amount: 116, currency: "USD", rate: 17, method: "03", uuid: nuevo, relatedUuid: facturaUsd.uuid_fiscal,
};

Deno.test("La paridad se coteja como decimal y el monto total en pesos se redondea una sola vez", () => {
  const euros = sustitutoXml.replaceAll('"USD"', '"EUR"').replace('TipoCambioP="17"', 'TipoCambioP="20.125000"')
    .replace('Monto="116"', 'Monto="1.00"').replace('MontoTotalPagos="1972"', 'MontoTotalPagos="20.13"');
  const fields = { ...data, currency: "EUR" as const, rate: 20.125, amount: 1 };
  assert.equal(issuedRepIssue(euros, fields), undefined);
  assert.ok(issuedRepIssue(euros.replace("20.13", "20.12"), fields));
  assert.ok(issuedRepIssue(euros, { ...fields, rate: 20.125001 }));
});

Deno.test("La fecha del timbre, EquivalenciaDR y el total no sustituyen la evidencia del pago", () => {
  for (const fields of [
    { paymentOn: undefined }, { paymentOn: data.date }, { method: "01" }, { relatedUuid: null },
    { relatedUuid: original }, { rate: 1 }, { amount: 115.99 }, { currency: "EUR" as const },
  ]) assert.ok(issuedRepIssue(sustitutoXml, { ...data, ...fields }));
  for (const value of ["", "0", "-17", "17e0", "17.0000001", "17.01", "NaN", "Infinity"]) {
    assert.ok(issuedRepIssue(sustitutoXml.replace('TipoCambioP="17"', 'TipoCambioP="' + value + '"'), data));
  }
  assert.ok(issuedRepIssue(sustitutoXml.replace('TipoCambioP="17"', ""), data));
  assert.ok(issuedRepIssue(sustitutoXml.replace('TipoCambioP="17"', 'TipoCambioP="1"'), { ...data, rate: 1 }));
});

Deno.test("Un REP por aplicación exige un solo pago y documento relacionado dentro del complemento", () => {
  for (const extra of [
    '<p:Pago/>', '<p:DoctoRelacionado/>', '<p:Totales/>', '<p:Pagos/>', '<tfd:TimbreFiscalDigital/>',
  ]) assert.ok(issuedRepIssue(sustitutoXml.replace("</p:Pago>", extra + "</p:Pago>"), data));
  assert.ok(issuedRepIssue(sustitutoXml.replace('TipoCambioP="17"', 'TipoCambioP="17" TipoCambioP="1"'), data));
  const comments = "<!-- <p:Pago/> --><![CDATA[<p:Pago/>]]>";
  assert.equal(issuedRepIssue(sustitutoXml.replace("</p:Pago>", comments + "</p:Pago>"), data), undefined);
  const outside = sustitutoXml.replace("<p:Pagos ", "</cfdi:Complemento><p:Pagos ")
    .replace("</p:Pagos>", "</p:Pagos><cfdi:Complemento>");
  assert.ok(issuedRepIssue(outside, data));
});
