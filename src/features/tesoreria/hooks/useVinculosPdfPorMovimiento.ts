import { useQuery } from "@tanstack/react-query";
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
}

const TAMANO_LOTE = 200;

function enlace({ cuenta, mes, linea }: z.infer<typeof vinculoPdf>) {
  if (!mes) return undefined;
  const params = new URLSearchParams({ cuenta, mes });
  if (linea) params.set("linea", linea);
  return `${ROUTES.TESORERIA_CONCILIACION}?${params}`;
}

export function useVinculosPdfPorMovimiento(movimientoIds: readonly string[]) {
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
  return { ...consulta, data: habilitada && consulta.isSuccess && !consulta.isFetching ? consulta.data ?? undefined : undefined };
}
