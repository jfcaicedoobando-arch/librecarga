import { useQuery } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { fetchLibroPagos } from "../services/libroPagos";

/** Una consulta del libro por fecha. Nunca usar el concepto bancario para atribuir un cliente. */
export function useCobrosDelDia(cuenta: string, fecha: string, tipo: "cobro" | "pago" = "cobro") {
  const sesion = captureAuthDataScope();
  const org = sesion.organizationId;
  return useQuery({
    queryKey: consultaTesoreria([...tesoreria.libroPagos(fecha, fecha, org), tipo === "cobro" ? "cobros" : "pagos", cuenta], sesion),
    gcTime: 0,
    enabled: !!org && !!cuenta && !!fecha,
    retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const libro = await fetchLibroPagos(fecha, fecha, org);
      sesion.assertCurrent();
      return libro.pagos.filter(p =>
        p.tipo === tipo && p.fecha === fecha && (
          p.cuenta_bancaria_id === cuenta ||
          // El ingreso de un lote puede guardar la cuenta sólo en el apunte.
          // El consumidor cruza el movimiento_id con la bandeja de esa cuenta.
          (!p.cuenta_bancaria_id && p.lote_id && p.movimiento_id)
        ),
      );
    },
  });
}
