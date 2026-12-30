import { vi, describe, it, expect, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { createWrapper } from '@/test/utils/queryWrapper';

const { mockFetchStats } = vi.hoisted(() => ({
  mockFetchStats: vi.fn(),
}));

vi.mock('@/features/operaciones/services', () => ({
  fetchOperacionesStats: mockFetchStats,
}));

vi.mock('@/hooks/shared', () => ({
  useOrgActiva: () => ({ organizationId: 'org-1' }),
}));

import { useOperacionesData } from '../useOperacionesData';
import { useOperacionesPageController } from '../useOperacionesPageController';

describe('useOperaciones Hooks', () => {
  beforeEach(() => {
    mockFetchStats.mockReset();
  });


  const mockData = {
    global: { totalActivas: 10, totalContenedores: 5, totalCriticos: 1, totalEnPuerto: 2 },
    operadores: [{ nombre: 'Op1', cargasEsteMes: 5, historico: [{ mes: 'Jan', creados: 2, llegados: 1 }] }],
    historicoGlobal: [{ mes: 'Jan', creadas: 5, llegadas: 3 }],
    mesesLabels: ['Jan']
  };

  it('useOperacionesData parses server stats', async () => {
    mockFetchStats.mockResolvedValueOnce(mockData);
    const { result } = renderHook(() => useOperacionesData(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.global.totalActivas).toBe(10);
    expect(result.current.operadores[0].embarquesPorEstado).toEqual({});
  });

  it('conserva el detalle por estado cuando lo envía el servidor', async () => {
    const embarquesPorEstado = { Confirmado: { total: 2, truncated: true, items: [{ id: 'e1' }] } };
    mockFetchStats.mockResolvedValueOnce({ ...mockData, operadores: [{ ...mockData.operadores[0], embarquesPorEstado }] });
    const { result } = renderHook(() => useOperacionesData(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.operadores[0]?.embarquesPorEstado).toEqual(embarquesPorEstado));
  });

  it('useOperacionesData handles empty data', async () => {
    mockFetchStats.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useOperacionesData(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.global.totalActivas).toBe(0);
  });

  it('useOperacionesPageController calculates derived state', async () => {
    mockFetchStats.mockResolvedValue(mockData);
    const { result } = renderHook(() => useOperacionesPageController(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.totalAlertas).toBe(3);
    expect(result.current.balancePct).toBe(60);
  });

  it('no calcula el balance sin salidas del mes', async () => {
    mockFetchStats.mockResolvedValue({
      ...mockData, historicoGlobal: [{ mes: 'Jan', creadas: 0, llegadas: 3 }],
    });
    const { result } = renderHook(() => useOperacionesPageController(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.llegadasEsteMes).toBe(3);
    expect(result.current.balancePct).toBeNull();
  });

  it('useOperacionesPageController handles operator filter', async () => {
    mockFetchStats.mockResolvedValue(mockData);
    const { result } = renderHook(() => useOperacionesPageController(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    
    act(() => {
      result.current.setOperadorChart('Op1');
    });
    
    expect(result.current.creadasEsteMes).toBe(5);
  });
});
