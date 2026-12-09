// supabase/functions/enviar-cotizacion-email/index.ts
// Orquesta el envío de una cotización por correo en 2 pasos: prepare + send.
// La lógica pesada vive en `handlers.ts`; este archivo solo valida JWT,
// carga la cotización y enruta a `handlePrepare` o `handleSend`.
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { buildCors, handlePreflightStrict } from '../_shared/cors.ts';
import { authenticateOrRespond } from '../_shared/auth.ts';
import { handlePrepare, handleSend } from './handlers.ts';
import type { AdminClient, Cotizacion } from './sendHelpers.ts';

function makeJson(cors: Record<string, string>) {
  return (data: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
}

type JsonFn = ReturnType<typeof makeJson>;

type LoadResult = { res: Response } | { cot: Cotizacion };

async function loadCotizacion(
  admin: AdminClient,
  cotizacionId: string,
  userId: string,
  json: JsonFn,
): Promise<LoadResult> {
  const { data, error } = await admin
    .from('cotizaciones')
    .select('id, folio, organization_id, cliente_id, cliente_nombre, origen, destino, incoterm, modo, fecha_vigencia, estado, deleted_at, es_prospecto, oportunidad_id, prospecto_email')
    .eq('id', cotizacionId)
    .maybeSingle();
  // El cliente sin tipos devuelve campos `unknown`: se fija la forma esperada.
  const cot = data as Cotizacion | null;
  if (error || !cot) return { res: json({ error: 'Cotización no encontrada' }, 404) };
  if (cot.deleted_at) return { res: json({ error: 'Cotización eliminada' }, 400) };

  const { data: membership } = await admin
    .from('organization_members')
    .select('id')
    .eq('organization_id', cot.organization_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!membership) return { res: json({ error: 'No tienes acceso a esta cotización' }, 403) };
  return { cot };
}

Deno.serve(wrapEdgeHandler("enviar-cotizacion-email", async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;

  const cors = buildCors(req);
  const json = makeJson(cors);

  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const auth = await authenticateOrRespond(req, (data, status) => json(data, status), 'Missing authorization');
  if (auth instanceof Response) return auth;
  const admin = auth.adminClient;
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const action = String(body.action ?? '');
  const cotizacionId = String(body.cotizacion_id ?? '');
  if (!cotizacionId) return json({ error: 'cotizacion_id requerido' }, 400);

  const loaded = await loadCotizacion(admin, cotizacionId, auth.userId, json);
  if ('res' in loaded) return loaded.res;
  const { cot } = loaded;

  const timestamp = Date.now();
  const pdfPath = `${cot.organization_id}/${cot.id}/${cot.folio}-${timestamp}.pdf`;

  if (action === 'prepare') return handlePrepare(admin, pdfPath, cors, auth.userId, { cot, expectedFingerprint: body.fiscal_fingerprint });
  if (action !== 'send') return json({ error: 'action inválida (prepare|send)' }, 400);

  return handleSend({
    admin,
    supabaseUrl,
    supabaseServiceKey,
    cot,
    userId: auth.userId,
    userEmail: auth.email ?? '',
    body,
    timestamp,
    cors,
  });
}));
