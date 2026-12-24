import { clienteConciliacion } from "@/services/conciliacion2027";
import { lecturaPdf, type CuentaPdf } from "../domain/estadoPdf";

export class ErrorLecturaPdf extends Error {}

export async function leerEstadoPdf(cuenta: CuentaPdf, id: string) {
  const { data, error } = await clienteConciliacion().functions.invoke<{ lectura: unknown; modelReport?: unknown }>("parse-bank-statement", {
    body: { cuenta: cuenta.id, id },
    headers: { "x-organization-id": cuenta.organization_id },
  });
  // Nunca reenviar al operador el cuerpo de error del proveedor o el contenido del PDF.
  if (error) {
    const status = error.context?.status;
    if (status === 402) throw new ErrorLecturaPdf("Pide al administrador revisar el crédito de IA.");
    if (status === 504) throw new ErrorLecturaPdf("Se agotó el tiempo de lectura.");
    if (status === 422) throw new ErrorLecturaPdf("Comprueba si el PDF tiene contraseña, está dañado o supera 500 páginas.");
    if (status === 429) throw new ErrorLecturaPdf("Se alcanzó el límite de lecturas. Intenta más tarde.");
    if (status === 403) throw new ErrorLecturaPdf("Comprueba la empresa activa y tu permiso de Tesorería.");
    throw new ErrorLecturaPdf("La lectura automática no terminó.");
  }
  const resultado = lecturaPdf.safeParse(data?.lectura);
  if (!resultado.success || resultado.data.status !== "review")
    throw new ErrorLecturaPdf("La lectura automática está incompleta.");
  const modelReport = data?.modelReport === "model_reported" ? "model_reported" : "model_unreported";
  return { ...resultado.data, modelReport };
}
