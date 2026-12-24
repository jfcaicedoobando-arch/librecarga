import { strict as assert } from "node:assert";
import { type Link, SyncError } from "./client.ts";
import { checkDocumentReceiver } from "./documentCapabilities.ts";

const link: Link = {
  org: "empresa", company: "demo", credential: "test", state: "paused", rfc: "AAA010101AAA", cutoff: "2026-01-01",
  modified_at: "", revision: 1, suspended: false, remote_suspended: false, cursor_seq: 0, conciliacion_2027: true,
};
const receipt = {
  company: link.company, rfc: link.rfc, org: link.org, cutoff: link.cutoff, suspended: false,
  bankStatements: 1, bankDocuments: 1, bankSettlementDate: 1, costCoverage: 1,
};
Deno.test("La versión anterior conserva las operaciones y no recibe un documento sin acreditar su capacidad", async () => {
  for (const feature of ["bankStatements", "bankSettlementDate", "costCoverage"] as const) {
    const query = (change: object) =>
      checkDocumentReceiver(link, feature, (_link, path, body) => {
        assert.equal(path, "document-capabilities");
        assert.equal(body, undefined);
        return Promise.resolve({ ...receipt, ...change });
      });
    await query({});
    if (feature !== "costCoverage") {
      for (const bankDocuments of [undefined, false, 0, "1", 2]) {
        await assert.rejects(query({ bankDocuments }), /LC_BANK_UPGRADE/);
      }
    } else {
      await query({ bankDocuments: undefined });
    }
    if (feature === "bankStatements") await query({ bankSettlementDate: undefined });
    if (feature === "bankSettlementDate") await assert.rejects(query({ bankSettlementDate: undefined }), /LC_BANK_UPGRADE/);
    await assert.rejects(query({ [feature]: 0 }), /UPGRADE/);
    await assert.rejects(
      checkDocumentReceiver(link, feature, () => Promise.reject(new SyncError("LC_ROUTE", 404))),
      /UPGRADE/,
    );
    for (const d of [{ company: "otra" }, { rfc: "otro" }, { org: "otra" }, { suspended: true }, { cutoff: "2027-01-01" }]) {
      await assert.rejects(query(d), /LC_SUSPENDED/);
    }
    await assert.rejects(checkDocumentReceiver({ ...link, conciliacion_2027: false }, feature), /LC_SUSPENDED/);
  }
});
