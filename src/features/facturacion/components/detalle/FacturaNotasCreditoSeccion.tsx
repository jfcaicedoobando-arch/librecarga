/**
 * FacturaNotasCreditoSeccion — lista las NCs ligadas a una factura y
 * permite crear, timbrar, descargar, reenviar y cancelar cada una.
 */
import { useMemo, useState } from "react";
import { FileMinus } from "lucide-react";
import { usePermissions } from "@/hooks/shared";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useNotasCreditoDeFactura } from "@/features/facturacion/hooks/useNotasCreditoDeFactura";
import { usePagosFactura } from "@/features/facturacion/hooks";
import { useTimbrarNotaCredito, useCancelarNotaCredito } from "@/features/facturacion/hooks/useNotaCreditoFacturapi";
import { useAmbienteEmision } from "@/features/facturacion/hooks/useAmbienteEmision";
import { FacturaNotasCreditoTable } from "./FacturaNotasCreditoTable";
import { VinculosNotaCredito } from "./VinculosNotaCredito";
import { FacturaNotasCreditoModales } from "./FacturaNotasCreditoModales";
import type { Moneda } from "@/features/facturacion/types";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { ClaimPendingBanner } from "./ClaimPendingBanner";
import { NuevaNotaCreditoButton } from "./NuevaNotaCreditoButton";
import { admiteVinculos, parseConceptosSugeridos, usaCuadreAgrupadoNC } from "./facturaNotasCreditoConceptos";

interface Props {
  facturaId: string;
  facturaNumero: string;
  /** B-24: fecha de emisión de la factura (cota inferior de la fecha de NC). */
  fechaFactura?: string | null;
  monedaFactura: Moneda;
  tipoCambioFactura: number;
  saldoFactura: number;
  /** P1: el saldo no es confiable (falló la lectura de pagos o NC aplicadas). */
  saldoError?: boolean;
  uuidFacturaOriginal: string | null;
  snapshotEmision: unknown;
  clienteNombre?: string | null;
  rfcCliente?: string | null;
  organizationId?: string | null;
  canEdit: boolean;
  soloLectura?: boolean;
}

function usePermisoVinculos({ canEdit, soloLectura, uuidFacturaOriginal, organizationId }: Props) {
  const { role } = usePermissions();
  return canEdit && !soloLectura && uuidFacturaOriginal && organizationId
    && (role === "admin" || role === "admin_org" || role === "contador") ? organizationId : null;
}

export function FacturaNotasCreditoSeccion(props: Props) {
  const { facturaId, facturaNumero, fechaFactura, monedaFactura, tipoCambioFactura, saldoFactura, saldoError, uuidFacturaOriginal, snapshotEmision, clienteNombre, rfcCliente, organizationId, canEdit, soloLectura } = props;
  const [openCrear, setOpenCrear] = useState(false);
  const [emailNcId, setEmailNcId] = useState<string | null>(null);
  const [cancelarNcId, setCancelarNcId] = useState<string | null>(null);
  const [timbrarNcId, setTimbrarNcId] = useState<string | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const organizacionRevision = usePermisoVinculos(props);

  const timbrar = useTimbrarNotaCredito(facturaId);
  const cancelar = useCancelarNotaCredito(facturaId);
  const { data: ambienteOrg } = useAmbienteEmision(organizationId, canEdit);

  const { data: notas = [], isLoading, isError, isFetching, refetch } = useNotasCreditoDeFactura(facturaId);
  const notaACancelar = notas.find((nota) => nota.id === cancelarNcId);
  const notaATimbrar = notas.find((nota) => nota.id === timbrarNcId);
  const { data: pagos = [] } = usePagosFactura(facturaId);

  const conceptosSugeridos = useMemo(
    () => parseConceptosSugeridos(snapshotEmision),
    [snapshotEmision],
  );

  // Los cobros con REP cancelado no cuentan: el dinero se reversó, así que la
  // NC se emite como si la factura siguiera sin cobrar (SAT: 15 Condonación).
  const cobroVigente = useMemo(
    () => pagos.find((p) => p.estado_rep !== "Cancelado"),
    [pagos],
  );

  return (
    <section className="lc-section space-y-3">
      <header className="flex flex-wrap gap-y-2 flex-row items-center justify-between space-y-0">
        <SectionHeading icon={<FileMinus aria-hidden className="size-4 text-muted-foreground" />}>Notas de crédito
          {!isLoading && !isError && (
            <span className="text-body-sm text-muted-foreground font-normal">({notas.length})</span>
          )}
        </SectionHeading>
        <NuevaNotaCreditoButton canEdit={canEdit} saldo={saldoFactura} saldoError={saldoError} onCrear={() => setOpenCrear(true)} />
      </header>
      <div className="space-y-3">
        {isError ? (
          <ErrorStateInline
            title="No se pudieron cargar las notas de crédito"
            message="Reintenta para consultar las notas asociadas a esta factura."
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        ) : isLoading ? (
          <EmptyStateInline loading message="Cargando…" className="py-2" />
        ) : notas.length === 0 ? (
          <p className="text-body text-muted-foreground">Esta factura no tiene notas de crédito.</p>
        ) : (
          <>
            {/* Ola 5 · RG4-4: una NC con claim PENDING atascado se recupera
                con el mismo flujo que las facturas. */}
            {notas
              .filter((nc) => nc.facturapi_id?.startsWith("PENDING:"))
              .map((nc) => (
                <ClaimPendingBanner
                  key={nc.id}
                  facturaId={facturaId}
                  notaCreditoId={nc.id}
                  soloLectura={soloLectura}
                  facturapiId={nc.facturapi_id}
                  facturapiClaimAt={nc.facturapi_claim_at}
                />
              ))}
            <FacturaNotasCreditoTable
              notas={notas}
              canEdit={canEdit}
              soloLectura={soloLectura}
              uuidFacturaOriginal={uuidFacturaOriginal}
              timbrando={timbrar.isPending}
              onTimbrar={(id) => { if (canEdit) setTimbrarNcId(id); }}
              onEmail={setEmailNcId}
              onCancelar={setCancelarNcId}
              onVinculos={organizacionRevision ? setRevision : undefined}
            />
            {organizacionRevision && revision && notas.some(n => n.id === revision && admiteVinculos(n)) && (
              <VinculosNotaCredito key={[organizacionRevision, facturaId, revision].join("/")} factura={facturaId} nota={revision}
                organizacion={organizacionRevision} cerrar={() => setRevision(null)} />
            )}
          </>
        )}
      </div>

      <FacturaNotasCreditoModales
        canEdit={canEdit}
        soloLectura={soloLectura}
        factura={{
          facturaId,
          facturaNumero,
          fechaFactura,
          monedaFactura,
          tipoCambioFactura,
          saldoFactura,
          uuidFacturaOriginal,
          conceptosSugeridos,
          cuadreAgrupado: usaCuadreAgrupadoNC(snapshotEmision),
          facturaCobrada: !!cobroVigente,
          formaPagoCobro: cobroVigente?.forma_pago ?? null,
          clienteNombre,
          rfcCliente,
          organizationId,
          ambienteOrg,
        }}
        modales={{
          openCrear,
          setOpenCrear,
          emailNcId,
          setEmailNcId,
          cancelarNcId,
          setCancelarNcId,
          notaATimbrar,
          notaACancelar,
          timbrando: timbrar.isPending,
          cancelando: cancelar.isPending,
          onCloseTimbrar: () => setTimbrarNcId(null),
          onConfirmTimbrar: async () => {
            if (!canEdit || !notaATimbrar) return;
            try { await timbrar.mutateAsync(notaATimbrar.id); } finally { setTimbrarNcId(null); }
          },
          onConfirmCancelar: (motivo, sustituyeUuid) => {
            if (!canEdit || !notaACancelar) return;
            cancelar.mutate(
              { notaCreditoId: notaACancelar.id, motivo, sustituyeUuid },
              { onSuccess: () => setCancelarNcId(null) },
            );
          },
        }}
      />
    </section>
  );
}
