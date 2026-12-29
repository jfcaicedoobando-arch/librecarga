import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { Button } from "@/components/ui/button";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { revisar } from "../services/evidencia";
import { centavos, resto } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import type { DepositoLote } from "../domain/enlaceLote";
import type { DatosLote } from "../services/revisionLote";

export function DepositoSolicitado({ vista, deposito }: { vista: DatosLote; deposito: DepositoLote }) {
  const { cuenta, fecha, moneda } = vista;
  const mes = fecha.slice(0, 7);
  const sesion = captureAuthDataScope();
  const q = useQuery({
    queryKey: consultaTesoreria([...tesoreria.evidencias(cuenta, mes), "lote", vista.revision], sesion),
    gcTime: 0, retry: false,
    queryFn: async () => {
      sesion.assertCurrent();
      const datos = await revisar(cuenta, mes);
      sesion.assertCurrent();
      return datos;
    },
  });
  if (q.isError) return <p role="alert">Banco por cotejar. <Button type="button" variant="outline" onClick={() => void q.refetch()}>Reintentar cotejo</Button></p>;
  if (!q.data || q.isFetching) return <p role="status">Comprobando el depósito indicado…</p>;
  const filas = q.data.filas.filter(f => f.id === deposito.linea);
  const l = filas[0];
  if (filas.length !== 1 || l.statementId !== deposito.statementId || l.version !== deposito.version ||
      l.importe <= 0 || l.fecha !== fecha || moneda !== q.data.moneda) {
    return <p role="alert">Banco por cotejar. La línea o la versión del documento ya no coincide.</p>;
  }
  const importe = (c: number) => formatoImporteRevision(c / 100, moneda);
  const diferencia = centavos(vista.auxiliar) - centavos(l.importe);
  const ajustes = q.data.movimientos.filter(m => m.importe < 0 && m.fecha === fecha && centavos(m.importe) === diferencia);
  const destino = new URLSearchParams({ cuenta, mes, linea: l.id });
  return (
    <section aria-label="Depósito solicitado" className="lc-section space-y-1">
      <p>Depósito original {importe(centavos(l.importe))} · Disponible {importe(resto(l))}</p>
      <p className="font-medium">{diferencia === 0 ? "Coincide con el banco" : diferencia > 0 ? "El lote excede al banco" : "El lote es menor al depósito"}
        {" · "}{diferencia > 0 && "+"}{importe(diferencia)}</p>
      {ajustes.map(m => <p key={m.id}>{importe(-centavos(m.importe))} · {m.estadoConciliacion || "Por verificar"} · Sin compensación automática</p>)}
      <Link to={"/tesoreria/conciliacion?" + destino} className="text-primary underline">Revisar depósito en Conciliación</Link>
    </section>
  );
}
