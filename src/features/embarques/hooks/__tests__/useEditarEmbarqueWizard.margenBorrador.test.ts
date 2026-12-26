import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ejecutarGuardarEmbarque } from '../useEditarEmbarqueWizard.save';

const m = vi.hoisted(() => ({ consultar: vi.fn(), update: vi.fn(), notifyError: vi.fn(), notifySuccess: vi.fn(), assertCurrent: vi.fn() }));
vi.mock('../../services/aprobacionMargen', () => ({ consultarAprobacionMargen: m.consultar }));
vi.mock('@/lib/ui/appFeedback', () => ({ notifyError: m.notifyError, notifySuccess: m.notifySuccess }));
vi.mock('@/lib/auth/authOperationScope', () => ({ captureAuthDataScope: () => ({ assertCurrent: m.assertCurrent }) }));
vi.mock('../../services/evaluacionFiscalEmbarque', () => ({ prepararRevisionFiscalEmbarque: vi.fn() }));
type Deps = Parameters<typeof ejecutarGuardarEmbarque>[0];
function deps(estado = 'Borrador'): Deps {
  // Fixture mínima del guardado: el único cambio es costo/venta, no la ruta ni la revisión fiscal.
  return {
    id: 'emb-1', embarque: { id: 'emb-1', estado, cliente_id: 'cli-1', organization_id: 'org-1', updated_at: '2026-11-20' },
    methods: { getValues: (key?: string) => key === 'modo' ? 'Aéreo' : key === 'contenedores' ? [] : key ? null : {} },
    buildEmbarquePayload: () => ({ cliente_id: 'cli-1' }),
    buildConceptosVentaPayload: () => [{ descripcion: 'Flete', cantidad: 1, precio_unitario: 9800, moneda: 'USD' }],
    buildConceptosCostoPayload: () => [{ concepto: 'Flete', monto: 9445, moneda: 'USD' }],
    conceptosVenta: [{ cantidad: 1, precioUnitario: 9800, moneda: 'USD' }],
    conceptosCosto: [{ monto: 9445, moneda: 'USD' }],
    conceptosVentaDb: [], conceptosCostoDb: [], contactos: [], proveedoresDb: [],
    updateEmbarque: { mutateAsync: m.update }, registrarActividad: { mutate: vi.fn() },
    setCurrentStep: vi.fn(), volverAlDetalle: vi.fn(), margenMinimoPct: 9, puedeAutorizarMargen: false,
    signal: new AbortController().signal, solicitarRevisionFiscal: vi.fn(),
  } as unknown as Deps;
}
beforeEach(() => {
  vi.clearAllMocks(); m.update.mockResolvedValue(undefined); m.consultar.mockResolvedValue({ estado: 'pendiente' });
});
describe('guardar borrador de 3.62% con mínimo 9%', () => {
  it('A1 conserva el formulario y no registra éxito al perder el acuse', async () => {
    const input = deps();
    m.update.mockRejectedValueOnce({ message: 'TypeError: Failed to fetch (local)' });
    await ejecutarGuardarEmbarque(input);
    expect(m.update).toHaveBeenCalledOnce();
    expect(m.notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({ title: 'Guardado sin confirmar' }));
    expect(m.notifySuccess).not.toHaveBeenCalled();
    expect(input.registrarActividad.mutate).not.toHaveBeenCalled();
    expect(input.volverAlDetalle).not.toHaveBeenCalled();
  });
  it('coordinación guarda si el servidor ya implementa la aprobación', async () => {
    const input = deps();
    await ejecutarGuardarEmbarque(input);
    expect(m.update).toHaveBeenCalledOnce();
    expect(m.update.mock.calls[0][0]).toMatchObject({ id: 'emb-1', expectedUpdatedAt: '2026-11-20' });
    expect(m.notifyError).not.toHaveBeenCalled();
    expect(input.volverAlDetalle).toHaveBeenCalledOnce();
  });
  it('sin candidata aplicada NO libera el candado de margen', async () => {
    m.consultar.mockResolvedValue(null);
    await ejecutarGuardarEmbarque(deps());
    expect(m.update).not.toHaveBeenCalled();
    expect(m.notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({ title: 'Requiere autorización comercial' }));
  });
  it('falla de red NO permite guardar ni asumir aprobación', async () => {
    m.consultar.mockRejectedValue(new Error('Fallo de red'));
    await ejecutarGuardarEmbarque(deps());
    expect(m.update).not.toHaveBeenCalled();
    expect(m.notifyError).toHaveBeenCalled();
  });
  it('un embarque operativo mantiene el candado anterior', async () => {
    await ejecutarGuardarEmbarque(deps('Confirmado'));
    expect(m.consultar).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });
  it('cambio de organización antes de guardar cancela la mutación', async () => {
    m.assertCurrent.mockImplementationOnce(() => { throw new Error('Cambió la organización'); });
    await ejecutarGuardarEmbarque(deps());
    expect(m.update).not.toHaveBeenCalled();
  });
});

describe('OPE-10 autorización de margen operativo', () => {
  it('pide la paridad para una mezcla USD/MXN sin ofrecer confirmación', async () => {
    const input = deps('En Tránsito');
    input.puedeAutorizarMargen = true;
    input.confirmar = vi.fn(() => true);
    input.conceptosCosto = input.conceptosCosto.map(c => ({ ...c, moneda: 'MXN' }));
    await ejecutarGuardarEmbarque(input);
    expect(input.confirmar).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.notifyError).toHaveBeenCalledWith(undefined, expect.objectContaining({ title: 'Falta el tipo de cambio' }));
  });

  it('permite aprobar el porcentaje calculado en una operación homogénea USD', async () => {
    const input = deps('En Tránsito');
    input.puedeAutorizarMargen = true;
    input.confirmar = vi.fn(() => true);
    await ejecutarGuardarEmbarque(input);
    expect(input.confirmar).toHaveBeenCalledWith(expect.stringContaining('3.62 %'));
    expect(m.update).toHaveBeenCalledOnce();
  });
});
