import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { z } from "zod";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Button } from "@/components/ui/button";
import { DialogNuevaFacturaProveedor } from "@/features/cxp";
import { leerPropuestaFacturaBuzon, prepararFacturaBuzon } from "@/features/cxp/services";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useAuth } from "@/lib/contexts/AuthContext";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { formatCurrency } from "@/lib/formatters/numbers";
import { decidirAG06 } from "@/services/ag06";
import { useCapturaDesdeBuzon } from "../hooks/useCapturaDesdeBuzon";
import { bandejas } from "../queryKeys";

interface Props {
  abrirArchivo: (path: string, nombre: string) => Promise<void>;
}

export function PropuestaFacturaBuzon({ abrirArchivo }: Props) {
  const [params] = useSearchParams();
  const id = params.get("ag06");
  const { organizationId } = useOrgActiva();
  const { user } = useAuth();
  if (!id || !organizationId || !user) return null;
  if (!z.uuid().safeParse(id).success) return <p role="alert">Enlace de propuesta inválido.</p>;
  return <Revision key={`${organizationId}/${user.id}/${id}`} id={id} org={organizationId}
    usuario={user.id} abrirArchivo={abrirArchivo} />;
}

function Revision({ id, org, usuario, abrirArchivo }: Props & { id: string; org: string; usuario: string }) {
  const captura = useCapturaDesdeBuzon();
  const [rechazar, setRechazar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [creada, setCreada] = useState<string>();
  const [error, setError] = useState<string>();
  const [decision, setDecision] = useState<"registrada" | "rechazada">();
  const consulta = useQuery({
    queryKey: bandejas.propuestaFactura(org, usuario, id),
    queryFn: () => leerPropuestaFacturaBuzon(id, org),
    enabled: ![captura.entrante, guardando, creada, decision].some(Boolean),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false,
  });
  const revision = consulta.data?.revision;
  const propuesta = consulta.data?.propuesta;
  const entrante = useMemo(() => captura.entrante && revision
    ? prepararFacturaBuzon(captura.entrante, revision.captura)
    : null, [captura.entrante, revision]);

  if (!propuesta || consulta.isError) return consulta.isFetching
    ? <p role="status">Verificando propuesta…</p>
    : <div role="alert">No se pudo verificar la propuesta y su PDF.{" "}
      <Button variant="outline" size="sm" onClick={() => void consulta.refetch()}>Reintentar</Button></div>;

  const estado = decision ?? propuesta.estado;
  const facturaId = creada ?? propuesta.facturaId;
  const resolver = async (factura?: string) => {
    if (guardando || estado !== "pendiente") return;
    const scope = captureAuthOperationScope();
    setGuardando(true);
    setError(undefined);
    if (factura) setCreada(factura);
    try {
      await decidirAG06(id, propuesta.version, Boolean(factura), factura);
      if (scope.isCurrent()) setDecision(factura ? "registrada" : "rechazada");
    } catch {
      if (scope.isCurrent()) setError(factura
        ? "La factura ya está capturada. Sólo falta confirmar el acuse de la propuesta."
        : "No se pudo verificar el rechazo. Vuelve a consultar la propuesta.");
    } finally {
      if (scope.isCurrent()) { setGuardando(false); setRechazar(false); }
    }
  };
  const pendiente = estado === "pendiente";
  const ocupado = [guardando, consulta.isFetching, captura.validando].some(Boolean);

  return (
    <section aria-label="Propuesta de factura de proveedor" className="space-y-2 rounded-lg border bg-card p-3 text-body-sm break-words">
      <h2 className="font-semibold" role="status">Propuesta MCP de captura · {estado}</h2>
      {error && <p role="alert">{error}</p>}
      {facturaId && (
        <div className="flex flex-wrap items-center gap-3">
          <Link className="font-medium underline" to={`/compras/facturas/${facturaId}`}>Ver factura capturada</Link>
          {pendiente && <Button size="sm" disabled={ocupado} onClick={() => void resolver(facturaId)}>Registrar acuse</Button>}
        </div>
      )}
      {pendiente && !facturaId && revision && <Resumen revision={revision} abrirArchivo={abrirArchivo} ocupado={ocupado}
        error={error} iniciar={() => void captura.iniciar(revision.row)} rechazar={() => setRechazar(true)}
        refrescar={() => void consulta.refetch()} />}
      {entrante && <DialogNuevaFacturaProveedor open entrante={entrante} onCapturada={resolver}
        onOpenChange={(abierto) => { if (!abierto) captura.cerrar(); }} />}
      <ConfirmActionDialog open={rechazar} onOpenChange={setRechazar} isPending={guardando}
        title="¿Rechazar la propuesta de captura?" confirmLabel="Rechazar propuesta"
        description="El PDF seguirá pendiente en el buzón y no se creará ninguna factura."
        onConfirm={() => resolver()} />
    </section>
  );
}

interface ResumenProps extends Props {
  revision: NonNullable<Awaited<ReturnType<typeof leerPropuestaFacturaBuzon>>["revision"]>;
  ocupado: boolean;
  error?: string;
  iniciar: () => void;
  rechazar: () => void;
  refrescar: () => void;
}

function Resumen({ revision, abrirArchivo, ocupado, error, iniciar, rechazar, refrescar }: ResumenProps) {
  return (
    <>
      <p><strong>{revision.row.proveedores?.nombre} · {revision.captura.folio}</strong> · {revision.row.embarques?.expediente}
        {" · "}{revision.captura.fecha} · {formatCurrency(revision.captura.importe, "USD")} · T/C {revision.captura.tipoCambio}</p>
      <p>{revision.captura.concepto} · {revision.captura.motivo}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={ocupado} onClick={() => iniciar()}>Revisar captura</Button>
        <Button size="sm" variant="outline" onClick={() => void abrirArchivo(revision.row.archivo_path, revision.row.nombre_archivo)}>Ver PDF</Button>
        <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => rechazar()}>Rechazar propuesta</Button>
        {error && <Button size="sm" variant="outline" onClick={() => refrescar()}>Volver a consultar</Button>}
      </div>
    </>
  );
}
