import { useEffect, useReducer } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { useRecuperarCobro } from "../hooks/useRecuperarCobro";
import { useDestinosCobros } from "../hooks/useDestinosCobros";
import { CAMBIO_COBRO, leerCobrosPendientes, type CobroPendiente } from "../domain/intentoCobro";

export function CobrosSinConfirmar({ permiteLote }: { permiteLote: boolean }) {
  const [, actualizar] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener("storage", actualizar);
    window.addEventListener(CAMBIO_COBRO, actualizar);
    return () => {
      window.removeEventListener("storage", actualizar);
      window.removeEventListener(CAMBIO_COBRO, actualizar);
    };
  }, []);
  const { lista, ilegibles } = leerCobrosPendientes();
  if (!lista.length && !ilegibles) return null;
  return <Alert variant="warning">
    <AlertTitle>Cobros sin confirmar</AlertTitle>
    <AlertDescription>
      {ilegibles && <p>No se pudieron leer todos los intentos. Verifica el historial de los cobros que faltan antes de registrar otro depósito.</p>}
      {lista.length > 0 && <p>Usa Recuperar cobro para consultar o completar el depósito con los datos originales,
        aunque el saldo haya cambiado. No vuelvas a registrar el mismo pago.</p>}
      {lista.length > 0 && <ListaCobrosPendientes lista={lista} permiteLote={permiteLote} />}
    </AlertDescription>
  </Alert>;
}

type Destinos = ReturnType<typeof useDestinosCobros>;

function ListaCobrosPendientes({ lista, permiteLote }: { lista: CobroPendiente[]; permiteLote: boolean }) {
  const destinos = useDestinosCobros(lista, permiteLote);
  return lista.map(pendiente => <Recuperar key={pendiente.id} pendiente={pendiente} permiteLote={permiteLote} destinos={destinos} />);
}

function describir({ id, datos }: CobroPendiente, destinos: Destinos) {
  const ids = datos.tipo === "lote" ? datos.renglones.map(r => r.factura_id) : [datos.factura_id];
  const folios = ids.slice(0, 3).map(f => destinos?.get(f)?.numero || "…" + f.slice(-8));
  const cliente = destinos?.get(ids[0])?.cliente_nombre;
  const detalle = datos.tipo === "lote" ? "Lote de " + ids.length + " facturas" : "Factura";
  const documentos = folios.join(", ") + (ids.length > 3 ? "…" : "");
  return [cliente, detalle + " " + documentos, "Intento " + id.slice(-8)].filter(Boolean).join(" · ");
}

function Recuperar({ pendiente, permiteLote, destinos }: {
  pendiente: CobroPendiente; permiteLote: boolean; destinos: Destinos;
}) {
  const recuperar = useRecuperarCobro();
  const { datos } = pendiente;
  if (datos.tipo === "lote" && !permiteLote) return <p>Solicita a Contabilidad que revise el lote.</p>;
  const monto = datos.tipo === "lote" ? datos.importe_recibido : datos.monto;
  const destino = describir(pendiente, destinos);
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    <span className="min-w-0 break-words">
      <strong className="block">{destino}</strong>
      {formatDate(datos.fecha_pago)} · {formatCurrency(monto, datos.moneda)} · {datos.referencia || "Sin referencia"}
    </span>
    <Button type="button" size="sm" variant="outline" loading={recuperar.isPending}
      aria-label={"Recuperar cobro · " + destino} onClick={() => recuperar.mutate(pendiente)}>Recuperar cobro</Button>
  </div>;
}
