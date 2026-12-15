import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createSupabaseMock } from '@/services/__tests__/_supabaseChainMock';

const { mockRef } = vi.hoisted(() => ({ mockRef: { current: null as ReturnType<typeof createSupabaseMock> | null } }));

vi.mock('@/integrations/supabase/client', () => ({
  get supabase() { return mockRef.current!.supabase; },
}));

// Ruido de CI: el caso de RPC fallida provoca a propósito `logger.error`.
// Mock LOCAL del logger (nunca un mock global de consola) para que el stack
// esperado no se imprima, pero el diagnóstico se siga afirmando.
const { loggerMock } = vi.hoisted(() => ({
  loggerMock: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/observability/logger', () => ({ logger: loggerMock }));

import { buscarGlobal } from '../index';

describe('search/index', () => {
  beforeEach(() => {
    mockRef.current = createSupabaseMock();
    loggerMock.error.mockReset();
  });

  it('buscarGlobal llama al RPC busqueda_global', async () => {
    mockRef.current!.setRpcResult('busqueda_global', { data: [{ id: '1', label: 'test' }], error: null });
    const result = await buscarGlobal('query');
    expect(mockRef.current!.rpcCalls[0]).toEqual({ fn: 'busqueda_global', args: { termino: 'query', limite: 5 } });
    expect(result).toEqual([{ id: '1', label: 'test' }]);
  });

  it('buscarGlobal retorna vacio si no hay termino', async () => {
    const result = await buscarGlobal('  ');
    expect(result).toEqual([]);
    expect(mockRef.current!.rpcCalls.length).toBe(0);
  });

  it('distingue una búsqueda sin coincidencias de una consulta fallida', async () => {
    mockRef.current!.setRpcResult('busqueda_global', { data: [], error: null });
    await expect(buscarGlobal('query')).resolves.toEqual([]);
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('9B reintenta una lectura de red y conserva la respuesta válida', async () => {
    const rpc = vi.spyOn(mockRef.current!.supabase, 'rpc');
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } } as never);
    mockRef.current!.setRpcResult('busqueda_global', { data: [{ id: '2' }], error: null });
    await expect(buscarGlobal('texto')).resolves.toEqual([{ id: '2' }]);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('9B no reenvía búsquedas canceladas durante la espera', async () => {
    const abort = new AbortController();
    mockRef.current!.setRpcResult('busqueda_global', { data: null, error: { message: 'TypeError: Failed to fetch' } });
    const pending = buscarGlobal('texto', 5, abort.signal);
    setTimeout(() => abort.abort(), 20);
    await expect(pending).resolves.toEqual([]);
    expect(mockRef.current!.rpcCalls).toHaveLength(1);
  });

  it('registra y propaga el error devuelto por el RPC', async () => {
    const error = { message: 'Falla de lectura', code: 'PGRST000', details: '', hint: '' };
    mockRef.current!.setRpcResult('busqueda_global', { data: null, error });

    await expect(buscarGlobal('query')).rejects.toBe(error);
    expect(loggerMock.error).toHaveBeenCalledExactlyOnceWith('busqueda_global', error);
  });
});
