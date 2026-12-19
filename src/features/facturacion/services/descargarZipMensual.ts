/**
 * Descarga el paquete ZIP mensual de CFDI (PDF+XML) generado del lado del PAC
 * vía la edge function `facturapi-descargar-zip` (SDK FacturApi 5.0.0,
 * métodos zip-requests). Devuelve un Blob listo para guardar en disco.
 *
 * v13.794.0
 */
import { supabase } from "@/integrations/supabase/client";

export interface DescargarZipMensualInput {
  organizationId: string;
  year: number;
  month: number; // 1-12
}

interface ZipUrlResponse {
  ok?: boolean;
  url?: string;
  filename?: string;
  expires_at?: string | null;
}

async function invokeDescargarZip(
  input: DescargarZipMensualInput,
  formato: "url" | "binario",
): Promise<Response> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error("Sesión expirada. Vuelve a iniciar sesión.");

  const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID as string;
  const url = `https://${projectId}.supabase.co/functions/v1/facturapi-descargar-zip`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      organization_id: input.organizationId,
      year: input.year,
      month: input.month,
      formato,
    }),
  });

  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const j = (await res.json()) as { error?: string; message?: string };
      msg = j.message ?? j.error ?? msg;
    } catch { /* respuesta no-JSON */ }
    throw new Error(msg);
  }

  return res;
}

export async function fetchZipMensual(input: DescargarZipMensualInput): Promise<Blob> {
  const res = await invokeDescargarZip(input, "binario");
  return await res.blob();
}

export function nombreZipMensual(year: number, month: number): string {
  const mm = String(month).padStart(2, "0");
  return `cfdis-${year}-${mm}.zip`;
}

function dispararDescargaUrl(url: string, filename: string): void {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("URL de descarga inválida.");
  }
  const a = document.createElement("a");
  a.href = parsed.toString();
  a.download = filename;
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function dispararDescargaBlob(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function descargarZipMensual(input: DescargarZipMensualInput): Promise<void> {
  const defaultFilename = nombreZipMensual(input.year, input.month);
  const res = await invokeDescargarZip(input, "url");
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const data = (await res.json()) as ZipUrlResponse;
    if (!data?.url) {
      throw new Error("El servidor no devolvió una URL de descarga válida.");
    }
    dispararDescargaUrl(data.url, data.filename || defaultFilename);
    return;
  }

  const blob = await res.blob();
  dispararDescargaBlob(blob, defaultFilename);
}
