/**
 * Botón "+ Nueva solicitud" en la Bandeja de Pricing (Opción B):
 * permite elegir una oportunidad CRM abierta (con buscador) y abrir
 * `SolicitudPricingDialog` pre-llenado sin salir de la bandeja.
 */
import { useState } from "react";
import { Link } from "react-router";
import { Plus, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import SearchInput from "@/components/shared/SearchInput";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOportunidades, type CrmOportunidadRow } from "@/features/crm/hooks/useOportunidades";
import { resolverClienteOportunidad } from "@/features/crm/services/pricing/pricingCrm";
import { SolicitudPricingDialog } from "./SolicitudPricingDialog";

const ROLES_SOLICITUD_PRICING = new Set([
  "vendedor",
  "gerente_comercial",
  "admin",
  "admin_org",
  "super_admin",
]);

function SelectorOportunidadBody({ onSelect }: { onSelect: (op: CrmOportunidadRow) => void }) {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useOportunidades({ search, pageSize: 30 });
  const oportunidades = data?.data ?? [];

  return (
    <div className="space-y-3">
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Buscar oportunidad o cliente…"
        aria-label="Buscar oportunidad o cliente"
        className="w-full"
      />
      {isLoading && <ListSkeleton rows={4} />}
      {!isLoading && oportunidades.length === 0 && (
        <div className="space-y-3 text-center">
          <EmptyStateInline message="No tienes oportunidades disponibles para vincular una solicitud." />
          <Button asChild size="sm">
            <Link to="/crm/oportunidades">Crear oportunidad en CRM</Link>
          </Button>
        </div>
      )}
      {oportunidades.length > 0 && (
        <div className="max-h-72 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
          {oportunidades.map((op) => {
            const meta = [op.cliente_nombre, op.modo, op.origen, op.destino].filter(Boolean).join(" · ");
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => onSelect(op)}
                className="w-full rounded-md border bg-card px-3 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="text-body-sm font-medium text-foreground">{op.nombre}</div>
                {meta && <div className="text-label text-muted-foreground">{meta}</div>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NuevaSolicitudDesdeBandejaButton({
  onRevisarTarifario,
}: {
  onRevisarTarifario?: (solicitudId: string) => void;
}) {
  const { effectiveRole } = useAuth();
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [resolviendo, setResolviendo] = useState(false);
  const [seleccionada, setSeleccionada] = useState<{ op: CrmOportunidadRow; clienteNombre: string } | null>(null);

  if (!effectiveRole || !ROLES_SOLICITUD_PRICING.has(effectiveRole)) return null;

  const handleSelectOportunidad = async (op: CrmOportunidadRow) => {
    if (resolviendo) return;
    setResolviendo(true);
    try {
      const clienteNombre = await resolverClienteOportunidad(op);
      setSelectorOpen(false);
      setSeleccionada({ op, clienteNombre });
    } finally {
      setResolviendo(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => setSelectorOpen(true)}>
        <Plus className="mr-1 size-4" /> Nueva solicitud
      </Button>
      <FormDialogShell
        open={selectorOpen}
        onOpenChange={setSelectorOpen}
        busy={resolviendo}
        icon={ClipboardList}
        title="Selecciona una oportunidad"
        description="Elige la oportunidad comercial a la que se vinculará la solicitud de Pricing."
        size="lg"
        footer={<Button type="button" variant="outline" onClick={() => setSelectorOpen(false)} disabled={resolviendo}>Cancelar</Button>}
      >
        {selectorOpen && <SelectorOportunidadBody onSelect={(op) => void handleSelectOportunidad(op)} />}
      </FormDialogShell>
      {seleccionada && (
        <SolicitudPricingDialog
          open
          onOpenChange={(open) => { if (!open) setSeleccionada(null); }}
          oportunidadId={seleccionada.op.id}
          clienteNombre={seleccionada.clienteNombre}
          oportunidadPrefill={seleccionada.op}
          onRevisarTarifario={onRevisarTarifario}
        />
      )}
    </>
  );
}
