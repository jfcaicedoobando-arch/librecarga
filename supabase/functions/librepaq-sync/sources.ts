import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { parseCfdi } from "../_shared/cfdiParser.ts";
import type { BridgeEvent, SourceData } from "./contract.ts";
import { SyncError } from "./client.ts";
import { issuedRepIssue } from "./issuedRep.ts";

import { isPurchase, purchaseAttachment } from "./purchaseAttachment.ts";

type SourceRow = SourceData & { _pdf?: string; _xml?: string; _invoice_xml?: string; _invoice_id?: string };
const issuedFolders: Record<string, string> = { sale: "emitidas", sale_credit: "notas-credito", rep: "rep" };
const cfdiTypes: Record<string, string> = {
  sale: "I",
  purchase: "I",
  sale_credit: "E",
  purchase_credit: "E",
  rep: "P",
};

function storagePath(value: string | undefined, prefix: string): string | null {
  if (!value || !prefix || /[\\%]/.test(value) || Array.from(value).some((c) => c.charCodeAt(0) < 32)) {
    return null;
  }
  // An old signed/public URL is only a source of a path. Storage never contacts its host.
  const path =
    value.replace(/^https?:\/\/[^/]+\/storage\/v1\/object\/(?:sign|public|authenticated)\/facturas\//i, "")
      .split(
        "?",
      )[0];
  if (
    !path.startsWith(prefix) || !/\.xml$/i.test(path) ||
    path.split("/").some((s) => !s || s === "." || s === "..")
  ) return null;
  return path;
}

async function originalXml(db: SupabaseClient, path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await db.storage.from("facturas").download(path);
  if (error) {
    const status = Number("statusCode" in error ? error.statusCode : 0);
    if (status === 404 || /(?:not[_ ]found|does not exist)/i.test(error.message)) return null;
    throw new Error("No se pudo leer el respaldo fiscal");
  }
  return data && data.size > 0 && data.size <= 5 * 1024 * 1024 ? await data.text() : null;
}

function taxMethod(xml: string): string {
  const clean = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, "");
  const tag = clean.match(/<(?:[\w.-]+:)?Comprobante\b[^>]*>/i)?.[0];
  return tag?.match(/\sMetodoPago\s*=\s*["'](PPD|PUE)["']/i)?.[1]?.toUpperCase() ?? "";
}

function issue(data: SourceData, reason: string): SourceData {
  return { ...data, issue: data.issue ? data.issue + ". " + reason : reason };
}

async function sourceRow(
  admin: SupabaseClient,
  org: string,
  kind: string,
  source: string,
  cutoff: string,
): Promise<SourceRow> {
  const { data: raw, error } = await admin.rpc("lp_source", {
    p_org: org,
    p_kind: kind,
    p_source: source,
    p_cutoff: cutoff,
  });
  if (error || !raw) throw new Error("No se pudo obtener la fuente contable");
  return raw as SourceRow;
}

export async function getSource(
  admin: SupabaseClient,
  org: string,
  kind: string,
  source: string,
  cutoff: string,
) {
  return (await sourceForDelivery(admin, org, kind, source, cutoff)).data;
}

export async function sourceForDelivery(
  admin: SupabaseClient,
  org: string,
  kind: string,
  source: string,
  cutoff: string,
): Promise<{ data: SourceData; pdf?: Blob }> {
  const { _pdf, ...row } = await sourceRow(admin, org, kind, source, cutoff);
  // Un proveedor extranjero también puede presentar un CFDI. Su UUID exige
  // el cotejo fiscal, incluso cuando el origen antiguo conserva ambos respaldos.
  if (isPurchase(kind)) {
    const uuid = row.uuid?.trim();
    if (uuid) {
      const { support: _support, ...fiscal } = row;
      return { data: await financialData(admin, org, kind, source, { ...fiscal, foreign: false, uuid }) };
    }
    if (row.foreign) delete row.uuid;
  }
  if (isPurchase(kind) && row.foreign && row.state === "active") {
    const { _xml: _x, _invoice_xml: _i, _invoice_id: _id, support: _previous, ...data } = row;
    const file = await purchaseAttachment(admin, org, kind, source, _pdf);
    return file
      ? { data: { ...data, support: file.support }, pdf: file.pdf }
      : { data: issue(data, "Falta un PDF original válido y verificable de la compra extranjera") };
  }
  return { data: await financialData(admin, org, kind, source, row) };
}

export async function snapshotPdf(
  admin: SupabaseClient,
  org: string,
  { kind, source }: Pick<BridgeEvent, "kind" | "source">,
  cutoff: string,
  support: string,
) {
  const row = await sourceRow(admin, org, kind, source, cutoff);
  if (row.uuid?.trim()) throw new SyncError("LC_CFDI_REQUIRES_NEW_VERSION", 409);
  const file = await purchaseAttachment(admin, org, kind, source, row._pdf);
  return file?.support === support ? file.pdf : null;
}

async function financialData(
  admin: SupabaseClient,
  org: string,
  kind: string,
  source: string,
  row: SourceRow,
): Promise<SourceData> {
  const { _xml, _invoice_xml, _invoice_id, ...data } = row;
  if (source.startsWith("bank:") && data.state === "pending") {
    return await statementMovement(admin, org, kind, source, data);
  }
  if (data.state === "excluded" || data.state === "cancelled" || !cfdiTypes[kind] || data.foreign) {
    return data;
  }
  const supplierRep = kind === "rep" && source.startsWith("supplier:");
  if (!supplierRep && kind === "rep" && data.state === "pending") return data;
  const expectedUuid = supplierRep ? data.relatedUuid : data.uuid;
  if (!expectedUuid) return issue(data, "Falta el UUID del comprobante de origen");
  return await readFiscal(admin, data, {
    org,
    kind,
    source,
    expectedUuid,
    supplierRep,
    _invoice_id,
    _invoice_xml,
    _xml,
  });
}

// Una línea importada y sin aplicación conserva el efectivo aunque se reabra la cartera.
// Una fila manual o pendiente de identificación sigue bloqueada.
async function statementMovement(
  admin: SupabaseClient,
  org: string,
  kind: string,
  source: string,
  data: SourceData,
) {
  if (
    !["receipt", "payment"].includes(kind) || data.category !== "banco_sin_aplicacion" ||
    !data.support || source !== "bank:" + data.support || !data.bankId || data.issue || !(data.amount > 0)
  ) return data;
  const { data: statement, error } = await admin.from("bbva_movimientos").select("id")
    .eq("organization_id", org).eq("id", data.support).eq("origen", "estado_cuenta")
    .eq("cuenta_bancaria_id", data.bankId).eq("estado_conciliacion", "Pendiente")
    .eq(kind === "receipt" ? "abono" : "cargo", data.amount).eq("fecha", data.date)
    .is("deleted_at", null).is("pago_factura_id", null).is("pago_proveedor_id", null)
    .is("pago_factura_lote_id", null).is("pago_proveedor_lote_id", null)
    .is("traspaso_id", null).is("anticipo_proveedor_id", null).maybeSingle();
  if (error) throw new Error("No se pudo verificar el movimiento del estado de cuenta");
  return statement ? { ...data, state: "active" as const } : data;
}

interface FiscalInput extends Pick<SourceRow, "_invoice_id" | "_invoice_xml" | "_xml"> {
  org: string;
  kind: string;
  source: string;
  expectedUuid: string;
  supplierRep: boolean;
}
async function readFiscal(admin: SupabaseClient, data: SourceData, input: FiscalInput): Promise<SourceData> {
  const { org, kind, source, expectedUuid, supplierRep, _invoice_id, _invoice_xml, _xml } = input;
  const issued = !supplierRep && issuedFolders[kind];
  const id = supplierRep ? _invoice_id : source;
  const folder = issued || (kind === "purchase_credit" ? "nc" : "cfdi");
  const prefix = issued ? `${org}/${folder}/` : `${org}/${folder}/${id}/`;
  const stored = supplierRep ? _invoice_xml : _xml;
  const candidate = stored ?? (issued ? prefix + expectedUuid + ".xml" : undefined);
  const xml = await originalXml(admin, storagePath(candidate, prefix));
  return checkedXml(xml, kind, supplierRep, expectedUuid, data);
}

function methodMismatch(kind: string, method: SourceData["method"], xml: string) {
  if (kind !== "sale" && kind !== "purchase") return false;
  const expected = method?.trim().toUpperCase();
  return !!expected && taxMethod(xml) !== expected;
}

function checkedXml(
  xml: string | null,
  kind: string,
  supplierRep: boolean,
  expectedUuid: string,
  data: SourceData,
): SourceData {
  const absent = (reason: string) => issue(supplierRep ? { ...data, state: "excluded" } : data, reason);
  if (!xml) return absent("Falta el XML original verificable");
  try {
    const fiscal = parseCfdi(xml);
    if (
      fiscal.uuid.toLowerCase() !== expectedUuid.toLowerCase() ||
      fiscal.tipo_comprobante !== (supplierRep ? "I" : cfdiTypes[kind])
    ) {
      return absent("El UUID o el tipo del XML difiere del documento de origen");
    }
    const party = supplierRep || kind.startsWith("purchase") ? fiscal.emisor.rfc : fiscal.receptor.rfc;
    if (data.rfc && party.toUpperCase() !== data.rfc.trim().toUpperCase()) {
      return absent("El RFC de la contraparte del XML difiere del documento");
    }
    if (supplierRep) {
      if (taxMethod(xml) !== "PPD") {
        return { ...data, state: "excluded", issue: "La factura no acredita pago en parcialidades" };
      }
      return data;
    }
    const problem = kind === "rep" ? issuedRepIssue(xml, data) : invoiceIssue(kind, xml, data, fiscal);
    return problem ? issue(data, problem) : { ...data, xml };
  } catch {
    return absent("El respaldo fiscal no contiene un CFDI válido");
  }
}

function invoiceIssue(kind: string, xml: string, data: SourceData, fiscal: ReturnType<typeof parseCfdi>) {
  if (methodMismatch(kind, data.method, xml)) {
    return "El método de pago PUE o PPD del XML difiere de la factura de origen";
  }
  if (fiscal.moneda !== data.currency || !(Math.abs(fiscal.total - data.amount) < 0.005)) {
    return "El importe o la moneda del XML difiere del documento";
  }
}
