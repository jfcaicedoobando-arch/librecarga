import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ROUTES } from "@/constants/routes";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { revisaBanco } from "@/lib/conciliacion2027";
import { consultarPiloto } from "@/services/conciliacion2027";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { leerAbonosFactura } from "../services/abonosFactura";
import { useVinculosPdfPorMovimiento, type VinculoPdfMovimiento } from "./useVinculosPdfPorMovimiento";

export interface ReferenciaAbono {
  id: string;
  cuenta: string;
  fecha: string;
  monto: number;
  moneda: string;
}

type Movimiento = Awaited<ReturnType<typeof leerAbonosFactura>>[number];

function movimientoValido(p: ReferenciaAbono, movimientos: Movimiento[]) {
  const filas = movimientos.filter(m => m.pago_factura_id === p.id);
  if (filas.length !== 1) return undefined;
  const [m] = filas;
  if (m.cuenta_bancaria_id !== p.cuenta || m.fecha !== p.fecha ||
    m.abono !== p.monto || m.cargo !== 0 || m.estado_conciliacion === "Ignorado") return undefined;
  return m.id;
}

export function enlaceAbono(p: ReferenciaAbono, vinculo?: VinculoPdfMovimiento) {
  if (!z.uuid().safeParse(p.cuenta).success || !z.iso.date().safeParse(p.fecha).success) return;
  const params = new URLSearchParams({ cuenta: p.cuenta, mes: p.fecha.slice(0, 7) });
  if (vinculo) {
    const verificado = new URLSearchParams(vinculo.href?.split("?")[1]);
    if (verificado.get("cuenta") !== p.cuenta || verificado.get("mes") !== p.fecha.slice(0, 7)) return;
    const linea = verificado.get("linea");
    if (linea && z.uuid().safeParse(linea).success) params.set("linea", linea);
    return { texto: vinculo.estado === "parcial" ? "Abono vinculado en parte" : "Abono vinculado al PDF",
      href: ROUTES.TESORERIA_CONCILIACION + "?" + params };
  }
  // Sin línea comprobada, solamente se puede abrir el periodo para elegirla.
  return { texto: "Abono por vincular", href: ROUTES.TESORERIA_CONCILIACION + "?" + params };
}

function useMovimientosFactura(org: string, referencias: readonly ReferenciaAbono[]) {
  const { role } = usePermissions();
  const sesion = captureAuthDataScope();
  const permitido = !!sesion.userId && org === sesion.organizationId && role === sesion.role &&
    revisaBanco(role) && hasRouteAccess(role, ROUTES.TESORERIA_CONCILIACION);
  const pagos = referencias.map(({ id, cuenta }) => ({ id, cuenta })).sort((a, b) => a.id.localeCompare(b.id));
  const consulta = useQuery({
    queryKey: consultaTesoreria([...tesoreria.vinculosPdfAll, "factura", pagos, role], sesion),
    enabled: permitido && pagos.length > 0,
    retry: false, staleTime: 15_000,
    queryFn: async () => {
      sesion.assertCurrent();
      const habilitado = await consultarPiloto(org);
      sesion.assertCurrent();
      return habilitado ? leerAbonosFactura(org, pagos, sesion.assertCurrent) : null;
    },
  });
  const datos = permitido && consulta.isSuccess && !consulta.isFetching ? consulta.data : undefined;
  return { datos, permitido };
}

export function useAbonosFactura(org: string, pago: string, referencias: readonly ReferenciaAbono[]) {
  const { datos, permitido } = useMovimientosFactura(org, referencias);
  const movimientos = datos ? datos.map(m => m.id) : [];
  const vinculos = useVinculosPdfPorMovimiento(movimientos);
  const referencia = referencias.find(r => r.id === pago);
  if (!permitido || datos === null) return;
  if (!datos || !referencia || !vinculos.data) return { texto: "Abono por verificar" };
  const movimiento = movimientoValido(referencia, datos);
  const enlace = movimiento && enlaceAbono(referencia, vinculos.data.get(movimiento));
  return enlace || { texto: "Abono por verificar" };
}
