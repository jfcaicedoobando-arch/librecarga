import { useQuery } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { fetchLibroPagos } from "../services/libroPagos";
import { rangoRep } from "../domain/soporteRep";

/** Sólo la distribución de abonos consulta fechas vecinas para cotejar REP. */
export function useCobrosDelDia(cuenta: string, fecha: string, uso: "cobro" | "pago" | "remesa" = "cobro") {
  const sesion = captureAuthDataScope();
  const org = sesion.organizationId;
  const tipo = uso === "pago" ? "pago" : "cobro";
  const rango = uso === "remesa" ? rangoRep(fecha) : { desde: fecha, hasta: fecha };
  const { desde, hasta } = rango ?? { desde: "", hasta: "" };
  return useQuery({
    queryKey: consultaTesoreria([...tesoreria.libroPagos(desde, hasta, org), tipo === "cobro" ? "cobros" : "pagos", cuenta], sesion),
    gcTime: 0,
    enabled: !!org && !!cuenta && !!desde && !!hasta,
    retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const libro = await fetchLibroPagos(desde, hasta, org);
      sesion.assertCurrent();
      return libro.pagos.filter(p =>
        p.tipo === tipo && p.fecha >= desde && p.fecha <= hasta && (
          p.cuenta_bancaria_id === cuenta ||
          // El ingreso de un lote puede guardar la cuenta sólo en el apunte.
          // El consumidor cruza el movimiento_id con la bandeja de esa cuenta.
          (!p.cuenta_bancaria_id && p.lote_id && p.movimiento_id)
        ),
      );
    },
  });
}
