import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import { cargoDirecto, prestamoVinculado } from "../domain/cargosDirectos";
import type { Bandeja } from "../domain/evidencia";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import { z } from "zod";
import { ROUTES } from "@/constants/routes";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { revisaBanco } from "@/lib/conciliacion2027";
import { clienteConciliacion, consultarPiloto } from "@/services/conciliacion2027";
import { consultaTesoreria, tesoreria } from "../queryKeys";

const vinculoPdf = z.object({
  movimiento: z.string().uuid(),
  estado: z.enum(["parcial", "vinculado"]),
  cuenta: z.string().uuid(),
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
  linea: z.string().uuid().nullable(),
});

export interface VinculoPdfMovimiento {
  estado: "parcial" | "vinculado";
  href?: string;
  directo?: boolean;
  prestamo?: ReturnType<typeof prestamoVinculado>;
}

const TAMANO_LOTE = 200;

function enlace({ cuenta, mes, linea }: z.infer<typeof vinculoPdf>) {
  if (!mes) return undefined;
  const params = new URLSearchParams({ cuenta, mes });
  if (linea) params.set("linea", linea);
  return `${ROUTES.TESORERIA_CONCILIACION}?${params}`;
}

interface PeriodoRevisado { cuenta: string; mes: string; movimientos: MovimientoBBVA[] }

const sinSuscripcion = () => () => undefined;

export function useVinculosPdfPorMovimiento(movimientoIds: readonly string[], periodo?: PeriodoRevisado) {
  const cliente = useQueryClient();
  const { role } = usePermissions();
  const sesion = captureAuthDataScope();
  const ids = [...new Set(movimientoIds)].sort();
  const habilitada = !!sesion.userId && !!sesion.organizationId && role === sesion.role && revisaBanco(role) && ids.length > 0;
  const consulta = useQuery({
    queryKey: consultaTesoreria([...tesoreria.vinculosPdfAll, ids, sesion.role], sesion),
    enabled: habilitada,
    retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const piloto = await consultarPiloto(sesion.organizationId!);
      sesion.assertCurrent();
      if (!piloto) return null;

      const resultado = new Map<string, VinculoPdfMovimiento>();
      for (let inicio = 0; inicio < ids.length; inicio += TAMANO_LOTE) {
        const lote = ids.slice(inicio, inicio + TAMANO_LOTE);
        const { data, error } = await clienteConciliacion().rpc("banco_vinculos_pdf_movimiento", { p_movimientos: lote });
        sesion.assertCurrent();
        if (error) throw error;
        for (const vinculo of z.array(vinculoPdf).parse(data)) {
          if (lote.includes(vinculo.movimiento)) {
            resultado.set(vinculo.movimiento, { estado: vinculo.estado, href: enlace(vinculo) });
          }
        }
      }
      return resultado;
    },
  });
  // Solo useRevisionMes configura y recarga la bandeja. Otro useQuery con
  // skipToken en esa clave puede sustituir su queryFn al invalidar Tesorería.
  const clave = habilitada && periodo?.cuenta && periodo.mes
    ? consultaTesoreria(tesoreria.evidencias(periodo.cuenta, periodo.mes), sesion)
    : undefined;
  const filas = useSyncExternalStore(
    clave ? cliente.getQueryCache().subscribe : sinSuscripcion,
    () => {
      const estado = clave && cliente.getQueryState<Bandeja>(clave);
      return estado?.status === "success" && estado.fetchStatus === "idle" ? estado.data?.filas : undefined;
    },
  );
  const pdf = habilitada && consulta.isSuccess && !consulta.isFetching ? consulta.data ?? undefined : undefined;
  const data = useMemo(() => marcarDirectos(pdf, periodo, filas), [pdf, periodo, filas]);
  return { ...consulta, data };
}

function marcarDirectos(pdf: Map<string, VinculoPdfMovimiento> | undefined, periodo?: PeriodoRevisado, filas?: Bandeja["filas"]) {
  if (!periodo || !pdf || !filas) return pdf;
  const { cuenta, mes, movimientos } = periodo;
  const porId = new Map(movimientos.map(m => [m.id, m]));
  const resultado = new Map(pdf);
  for (const fila of filas) {
    const m = porId.get(fila.vinculos[0]?.movimiento);
    if (!m || m.cuenta_bancaria_id !== cuenta) continue;
    const v = pdf.get(m.id);
    if (v?.estado === "vinculado" && v.href === enlace({ cuenta, mes, movimiento: m.id, estado: v.estado, linea: fila.id })) {
      const prestamo = prestamoVinculado(m, fila);
      if (prestamo) resultado.set(m.id, { ...v, prestamo });
      else if (cargoDirecto(m, fila)) resultado.set(m.id, { ...v, directo: true });
    }
  }
  return resultado;
}
