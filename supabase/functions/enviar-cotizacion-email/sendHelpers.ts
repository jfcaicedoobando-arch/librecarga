import { leerDestinatarios } from "../_shared/destinatariosEmail.ts";
/**
 * Helpers de `handleSend` extraídos de `handlers.ts` para respetar el límite de
 * 250 líneas por archivo (Power of 10 · regla de tamaño).
 *
 * Contiene el saneado del body, la resolución server-side del PDF (W-02) y del
 * ejecutivo desde la sesión (W-04).
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.1';
import { isEmail } from './emailValidation.ts';

export const BUCKET_PDF = 'cotizaciones-pdf';

/** Cliente con service role compartido por index/handlers/helpers. */
export type AdminClient = SupabaseClient;

export interface Destinatario { email: string; nombre?: string }

export interface Cotizacion {
  id: string; folio: string; organization_id: string; cliente_nombre: string;
  cliente_id?: string | null;
  origen: string; destino: string; incoterm: string; modo: string;
  fecha_vigencia: string | null; estado: string;
  /** v13.823.355 — necesarios para el candado de envío (prospecto/CRM). */
  es_prospecto?: boolean | null;
  oportunidad_id?: string | null;
  prospecto_email?: string | null;
  deleted_at?: string | null;
}

export interface Ejecutivo { nombre?: string; email?: string; telefono?: string }

export interface SendBodyParsed {
  destinatarios: Destinatario[];
  validRecipients: Destinatario[];
  ccEmails: string[];
  mensaje: string;
  asunto: string;
  pdfStoragePath: string;
  marcarEnviada: boolean;
  totales: { mxn?: string; usd?: string };
  ejecutivo: Ejecutivo;
}

/** Sanea un total mostrado en el correo: texto corto, sin HTML. */
function saneaTotal(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const limpio = valor.replace(/[<>]/g, '').trim().slice(0, 40);
  return limpio || undefined;
}

function dedupRecipients(rawDest: unknown, rawCc: unknown) {
  const destinatarios = leerDestinatarios(rawDest);
  const vistos = new Set<string>();
  const validRecipients: Destinatario[] = [];
  for (const d of destinatarios) {
    const email = typeof d?.email === 'string' ? d.email.trim().toLowerCase() : '';
    if (!email || !isEmail(email) || vistos.has(email)) continue;
    vistos.add(email);
    const nombre = typeof d.nombre === 'string' ? d.nombre.trim() : '';
    validRecipients.push({ email, ...(nombre ? { nombre } : {}) });
  }
  const ccEmails: string[] = [];
  for (const raw of Array.isArray(rawCc) ? rawCc : []) {
    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!email || !isEmail(email) || vistos.has(email)) continue;
    vistos.add(email);
    ccEmails.push(email);
  }
  return { destinatarios, validRecipients, ccEmails };
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

export function parseSendBody(body: Record<string, unknown>): SendBodyParsed {
  const { destinatarios, validRecipients, ccEmails } = dedupRecipients(body.destinatarios, body.cc);
  const totales = (body.totales ?? {}) as { mxn?: unknown; usd?: unknown };
  return {
    destinatarios,
    validRecipients,
    ccEmails,
    mensaje: sanitizeText(body.mensaje, 4000),
    asunto: sanitizeText(body.asunto, 200),
    // W-02 (auditoría R2): `body.pdf_path` se IGNORA. El path se resuelve
    // server-side bajo `${organization_id}/${cotizacion_id}/`; antes cualquier
    // miembro podía pedir un link firmado a CUALQUIER PDF del bucket, incluido
    // el de otra organización.
    pdfStoragePath: '',
    marcarEnviada: body.marcar_enviada !== false,
    totales: { mxn: saneaTotal(totales.mxn), usd: saneaTotal(totales.usd) },
    // W-04: el ejecutivo se resuelve desde la sesión, nunca desde el body.
    ejecutivo: {},
  };
}

/**
 * W-02: resuelve el PDF más reciente subido para ESTA cotización. El prefijo
 * lo construye el servidor con la org y el id de la cotización ya validados,
 * así que es imposible firmar un archivo ajeno.
 */
export async function resolverPdfPath(
  admin: AdminClient,
  cot: Cotizacion,
  fingerprint?: string,
): Promise<string | null> {
  const prefijo = `${cot.organization_id}/${cot.id}`;
  const { data: archivos, error } = await admin
    .storage.from(BUCKET_PDF)
    .list(prefijo, { limit: 20, sortBy: { column: 'created_at', order: 'desc' } });
  if (error || !archivos || archivos.length === 0) return null;
  // Seguridad: sólo se adjunta un objeto que storage reporta como PDF y ≤ 10 MB.
  const esPdfValido = (a: { metadata?: Record<string, unknown> | null }) => {
    const meta = a.metadata ?? {};
    const size = typeof meta.size === 'number' ? meta.size : Number.POSITIVE_INFINITY;
    return meta.mimetype === 'application/pdf' && size > 0 && size <= 10 * 1024 * 1024;
  };
  const pdf = archivos.find((a) => a.name.toLowerCase().endsWith('.pdf') && esPdfValido(a)
    && (fingerprint ? a.name.startsWith(`fiscal-${fingerprint}-`) : !a.name.startsWith("fiscal-")));
  return pdf ? `${prefijo}/${pdf.name}` : null;
}

/** W-04: datos del ejecutivo desde la sesión (no del body, evita suplantación). */
export async function resolverEjecutivo(
  admin: AdminClient,
  userId: string,
  userEmail: string,
): Promise<Ejecutivo> {
  const { data } = await admin.auth.admin.getUserById(userId);
  const meta = (data?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const nombre = typeof meta.full_name === 'string' && meta.full_name.trim()
    ? meta.full_name.trim()
    : (data?.user?.email ?? userEmail);
  const telefono = typeof meta.telefono === 'string' ? meta.telefono : undefined;
  return { nombre: nombre || undefined, email: data?.user?.email ?? userEmail, telefono };
}

export function buildTemplateData(
  cot: Cotizacion,
  parsed: SendBodyParsed,
  pdfLink: string,
  enlacePortal: string,
) {
  return {
    folio: cot.folio, cliente: cot.cliente_nombre, origen: cot.origen, destino: cot.destino,
    incoterm: cot.incoterm, modo: cot.modo, vigencia: cot.fecha_vigencia ?? undefined,
    totalMxn: parsed.totales.mxn, totalUsd: parsed.totales.usd,
    mensaje: parsed.mensaje, enlacePortal, enlacePdf: pdfLink,
    ejecutivoNombre: parsed.ejecutivo.nombre,
    ejecutivoEmail: parsed.ejecutivo.email,
    ejecutivoTelefono: parsed.ejecutivo.telefono,
  };
}
