import { describe, it, expect, vi } from 'vitest';
import { fetchClientUsers, inviteClientUser } from '../index';
import { FunctionsHttpError } from '@supabase/supabase-js';

const { mockSupabase } = vi.hoisted(() => ({
  mockSupabase: {
    functions: {
      invoke: vi.fn().mockResolvedValue({ data: [], error: null }),
    },
  },
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: mockSupabase,
}));

describe('cliente-usuarios/index', () => {
  it('fetchClientUsers invoca la edge function correctamente', async () => {
    await fetchClientUsers('cli1');
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('user-management', {
      body: { action: 'list-clients', cliente_id: 'cli1' }
    });
  });

  it('fetchClientUsers lanza error si la funcion retorna error', async () => {
    mockSupabase.functions.invoke.mockResolvedValueOnce({ data: null, error: new Error('Inv Error') });
    await expect(fetchClientUsers('cli1')).rejects.toThrow('Inv Error');
  });
  it('invitación conserva el candado de cuenta interna', async () => {
    mockSupabase.functions.invoke.mockResolvedValueOnce({ data: null, error: new FunctionsHttpError(new Response(
      JSON.stringify({ error: 'LC_CUENTA_NO_REINVITABLE: Ese correo ya tiene una cuenta interna.' }), { status: 409 },
    )) });
    await expect(inviteClientUser({ email: 'staff@example.test', cliente_id: 'c', organization_id: 'o' }))
      .rejects.toThrow('LC_CUENTA_NO_REINVITABLE');
  });
});
