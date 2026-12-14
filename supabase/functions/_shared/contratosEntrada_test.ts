import { leerDestinatarios } from "./destinatariosEmail.ts";
import { asFacturapiApi, FacturapiSdkContratoError } from "./facturapiSdk.ts";
import { conceptosNotaCredito } from "../facturapi-emitir-nota-credito/conceptos.ts";

Deno.test("Una línea de NC dañada nunca se descarta para emitir solo una parte", () => {
  const linea = { descripcion: "Flete", cantidad: 2, precio_unitario: 120, tasa_iva: 0.16 };
  if (conceptosNotaCredito([linea, linea]).length !== 2) throw new Error("Líneas válidas");
  for (const mala of [null, {}, { ...linea, tasa_iva: "0" }, { ...linea, cantidad: NaN },
    { ...linea, tipo_iva: "otro" }, { ...linea, precio_unitario: Infinity }]) {
    if (conceptosNotaCredito([linea, mala]).length) throw new Error("Se aceptó una NC incompleta");
  }
});

Deno.test("Los destinatarios se reducen a los campos de texto admitidos", () => {
  const correo = { email: "prueba@example.invalid" };
  const lista = leerDestinatarios([null, false, { email: 123 }, { ...correo, nombre: [], secreto: 1 }]);
  if (JSON.stringify(lista) !== JSON.stringify([correo])) throw new Error("Destinatario inválido");
});

Deno.test("Namespaces o métodos inválidos no se aceptan como SDK", () => {
  for (const cliente of [{ invoices: [] }, { invoices: { create: {} } },
    { invoices: {}, webhooks: { list: 1 } }]) {
    try {
      asFacturapiApi(cliente);
      throw new Error("Cliente inválido");
    } catch (e) {
      if (!(e instanceof FacturapiSdkContratoError)) throw e;
    }
  }
});
