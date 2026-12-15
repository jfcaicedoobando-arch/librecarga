/** Fallo técnico posterior al timbre. Conservar en telemetría sin incluir datos fiscales. */
export class TimbradoRecuperacionError extends Error {
  readonly persistenceCode?: string;
  constructor(readonly fiscalCode: "db_update_failed" | "claim_perdido", pgCode?: unknown) {
    super("El proveedor reportó el timbrado, pero falta confirmar el registro en LibreCarga. No vuelvas a timbrar. Abre el detalle de la factura y usa «Verificar y recuperar» si sigue pendiente.");
    if (typeof pgCode === "string" && ["55P03", "40001", "40P01", "23505", "23503", "23514", "23502", "P0001", "57014"].includes(pgCode)) {
      this.persistenceCode = pgCode;
    }
    this.name = "TimbradoRecuperacionError";
  }
}
