import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { captureAuthDataScope } from '@/lib/auth/authOperationScope';

const etiquetaSchema = z.object({
  autorizada_por: z.string().uuid().nullable(), autorizada_email: z.string().nullable(),
  autorizada_at: z.string().nullable(), vigente: z.boolean(),
});
export type EtiquetaMargen = z.infer<typeof etiquetaSchema>;
type RpcError = { code?: string; status?: number; message: string } | null;
type RpcEtiquetas = (name: 'consultar_etiquetas_margen_embarques', args: { p_ids: string[] }) => Promise<{
  data: unknown; error: RpcError; status?: number;
}>;

const RPC_ETIQUETAS = 'consultar_etiquetas_margen_embarques';
let rpcAusente = false;

export function resetEtiquetasMargenCache(): void {
  rpcAusente = false;
}

function esRpcAusente(error: RpcError, status?: number): boolean {
  if (!error && status !== 404) return false;
  if (error?.code === 'PGRST202') return error.message.includes(RPC_ETIQUETAS);
  return status === 404 || error?.status === 404 || error?.code === '404';
}

export async function consultarEtiquetasMargen(ids: string[]): Promise<Record<string, EtiquetaMargen>> {
  if (!ids.length || rpcAusente) return {};
  const scope = captureAuthDataScope();
  // SAFE-CAST: RPC candidata sin aplicar; no alterar los tipos generados de la base activa.
  const client = supabase as unknown as { rpc: RpcEtiquetas };
  const result: Record<string, EtiquetaMargen> = {};
  for (let from = 0; from < ids.length; from += 100) {
    const { data, error, status } = await client.rpc.call(supabase, RPC_ETIQUETAS, { p_ids: ids.slice(from, from + 100) });
    scope.assertCurrent();
    if (esRpcAusente(error, status)) {
      rpcAusente = true;
      return {};
    }
    if (error) throw error;
    Object.assign(result, z.record(z.string(), etiquetaSchema).parse(data));
  }
  return result;
}