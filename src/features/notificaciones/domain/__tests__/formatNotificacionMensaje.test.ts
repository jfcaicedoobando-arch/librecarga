import { describe, expect, it } from "vitest";
import { formatNotificacionMensaje } from "../formatNotificacionMensaje";

describe("formatNotificacionMensaje", () => {
  it("limpia mensajes crudos de Handover con Cliente FK y Terrestre N/A", () => {
    const raw =
      "Cliente: ACME S.A. | Cliente FK: No | Terrestre N/A | Laredo → Monterrey | EXW | Contenedor: N/A x1 | Peso: 500 kg | Vol: 0 m3 | Seguro: No";
    expect(formatNotificacionMensaje(raw)).toBe(
      "ACME S.A. (prospecto) · Terrestre · Laredo → Monterrey · EXW · Peso: 500 kg",
    );
  });

  it("conserva datos relevantes en Handover de cliente registrado con contenedor y seguro", () => {
    const raw =
      "Cliente: Exportadora MX | Cliente FK: Sí | Marítimo Importación | Shanghai → Manzanillo | FOB | Contenedor: 40HC x2 | Peso: 12000 kg | Vol: 45 m3 | Seguro: Sí";
    expect(formatNotificacionMensaje(raw)).toBe(
      "Exportadora MX · Marítimo Importación · Shanghai → Manzanillo · FOB · 40HC x2 · Peso: 12000 kg · Vol: 45 m3 · Con seguro",
    );
  });

  it("deja intactas las notificaciones que no son de Handover", () => {
    const msg = "Se registró una demora pendiente de autorización en ELIMP00011.";
    expect(formatNotificacionMensaje(msg)).toBe(msg);
  });
});
