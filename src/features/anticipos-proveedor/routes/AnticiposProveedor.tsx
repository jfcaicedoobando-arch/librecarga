import { useState, useMemo } from "react";
import { Plus, Inbox } from "lucide-react";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAnticiposProveedor, type AnticipoProveedorRow } from "../hooks/useAnticiposProveedor";
import { RegistrarAnticipoDialog } from "../components/RegistrarAnticipoDialog";
import { AplicarAnticipoDialog } from "../components/AplicarAnticipoDialog";
import { CancelarAnticipoDialog } from "../components/CancelarAnticipoDialog";
import { DevolverAnticipoDialog } from "../components/DevolverAnticipoDialog";
import { VincularEmbarqueAnticipoDialog } from "../components/VincularEmbarqueAnticipoDialog";

import { usePermissions, useTextoUrl } from "@/hooks/shared";
import { useProveedoresLite } from "@/features/proveedor/hooks";
import { PageSkeleton } from "@/components/shared/skeletons";
import EmptyState from "@/components/empty/EmptyState";
import { buildAnticipoColumns } from "./_sections/buildAnticipoColumns";
import { AnticipoMobileCard } from "./_sections/AnticipoMobileCard";
import { AnticiposKpis } from "./_sections/AnticiposKpis";

export default function AnticiposProveedor() {
  const { canEditFinance } = usePermissions();
  // M8 (Ola 8): filtros en la URL (link compartible).
  const [estado, setEstado] = useTextoUrl("estado", "todos");
  const [proveedorId, setProveedorId] = useTextoUrl("proveedor", "todos");
  const [soloSinEmbarque, setSoloSinEmbarque] = useState(false);
  const hayFiltros = estado !== "todos" || proveedorId !== "todos" || soloSinEmbarque;

  const [openRegistrar, setOpenRegistrar] = useState(false);
  const [anticipoParaAplicar, setAnticipoParaAplicar] = useState<AnticipoProveedorRow | null>(null);
  const [anticipoParaCancelar, setAnticipoParaCancelar] = useState<AnticipoProveedorRow | null>(null);
  const [anticipoParaDevolver, setAnticipoParaDevolver] = useState<AnticipoProveedorRow | null>(null);
  const [anticipoParaVincular, setAnticipoParaVincular] = useState<AnticipoProveedorRow | null>(null);

  const { data, isLoading, isError, refetch } = useAnticiposProveedor({
    estado: estado === "todos" ? null : estado,
    proveedorId: proveedorId === "todos" ? null : proveedorId,
    sinEmbarque: soloSinEmbarque,
  });

  const { data: proveedores = [] } = useProveedoresLite();

  const columns = useMemo(
    () =>
      buildAnticipoColumns({
        canEditFinance,
        onAplicar: setAnticipoParaAplicar,
        onCancelar: setAnticipoParaCancelar,
        onDevolver: setAnticipoParaDevolver,
        onVincularEmbarque: setAnticipoParaVincular,
      }),
    [canEditFinance],
  );
  if (isLoading) return <PageSkeleton />;

  return (
    <PageContainer>
      <PageHeader
        title="Anticipos a proveedores"
        description="Gestión de pagos por adelantado y aplicaciones a facturas"
        actions={
          <Button onClick={() => setOpenRegistrar(true)} disabled={!canEditFinance}>
            <Plus className="mr-2 h-4 w-4" /> Registrar anticipo
          </Button>
        }
      />

      <AnticiposKpis anticipos={data} />

      <Card className="mb-6">
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="w-full md:w-64">
              <Label htmlFor="anticipos-estado" className="text-overline text-muted-foreground mb-1.5 block">
                Estado
              </Label>
              <Select value={estado} onValueChange={setEstado}>
                <SelectTrigger id="anticipos-estado">
                  <SelectValue placeholder="Todos los estados" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos los estados</SelectItem>
                  <SelectItem value="disponible">Disponible</SelectItem>
                  <SelectItem value="aplicado_parcial">Aplicado parcial</SelectItem>
                  <SelectItem value="aplicado_total">Aplicado total</SelectItem>
                  <SelectItem value="cancelado">Cancelado</SelectItem>
                  <SelectItem value="devuelto">Devuelto</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="w-full md:w-80">
              <Label htmlFor="anticipos-proveedor" className="text-overline text-muted-foreground mb-1.5 block">
                Proveedor
              </Label>
              <Select value={proveedorId} onValueChange={setProveedorId}>
                <SelectTrigger id="anticipos-proveedor">
                  <SelectValue placeholder="Todos los proveedores" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos los proveedores</SelectItem>
                  {proveedores.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full md:w-64">
              <Label htmlFor="anticipos-vinculo" className="text-overline text-muted-foreground mb-1.5 block">
                Vínculo con embarque
              </Label>
              <Select
                value={soloSinEmbarque ? "sin" : "todos"}
                onValueChange={(v) => setSoloSinEmbarque(v === "sin")}
              >
                <SelectTrigger id="anticipos-vinculo" aria-label="Filtrar anticipos por vínculo con embarque">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="sin">Sólo sin embarque</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {/* MNY P2.9: un fallo de carga sin caché no debe verse como "no hay
              anticipos": la tabla muestra el error con reintento. */}
          {data.length === 0 && !isError ? (
            <EmptyState
              icon={Inbox}
              title={hayFiltros ? "No hay anticipos con estos filtros" : "No hay anticipos"}
              description={hayFiltros ? "Limpia los filtros para volver a ver los registros." : "Aún no hay anticipos registrados."}
              primaryAction={
                hayFiltros ? {
                  label: "Limpiar filtros",
                  onClick: () => { setEstado("todos"); setProveedorId("todos"); setSoloSinEmbarque(false); },
                } : canEditFinance ? {
                  label: "Registrar primer anticipo", onClick: () => setOpenRegistrar(true), variant: "outline",
                } : undefined
              }
            />
          ) : (
            <ResponsiveDataTable
              columns={columns}
              data={data}
              rowKey={(r) => r.id}
              isLoading={isLoading}
              isError={isError}
              onRetry={refetch}
              mobileCard={(row) => (
                <AnticipoMobileCard
                  row={row} canEditFinance={canEditFinance}
                  onAplicar={setAnticipoParaAplicar} onCancelar={setAnticipoParaCancelar}
                  onDevolver={setAnticipoParaDevolver} onVincularEmbarque={setAnticipoParaVincular}
                />
              )}
            />
          )}
        </CardContent>
      </Card>

      <RegistrarAnticipoDialog open={openRegistrar} onOpenChange={setOpenRegistrar} />
      <AplicarAnticipoDialog open={!!anticipoParaAplicar} onOpenChange={(o) => !o && setAnticipoParaAplicar(null)} anticipo={anticipoParaAplicar} />
      <CancelarAnticipoDialog open={!!anticipoParaCancelar} onOpenChange={(o) => !o && setAnticipoParaCancelar(null)} anticipo={anticipoParaCancelar} />
      <DevolverAnticipoDialog open={!!anticipoParaDevolver} onOpenChange={(o) => !o && setAnticipoParaDevolver(null)} anticipo={anticipoParaDevolver} />
      <VincularEmbarqueAnticipoDialog open={!!anticipoParaVincular} onOpenChange={(o) => !o && setAnticipoParaVincular(null)} anticipo={anticipoParaVincular} />
    </PageContainer>
  );
}
