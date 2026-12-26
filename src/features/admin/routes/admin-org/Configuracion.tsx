import { Link } from "react-router";
import { revisaBanco } from "@/lib/conciliacion2027";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Save, Building2, Receipt, Anchor, Wrench, Scale, ShoppingCart, TrendingUp } from "lucide-react";
import { useConfiguracionState, TabEmpresa, OrgInfoCard, TabFacturacion, TabCatalogos, TabOperaciones, TabCompras, TabComercial } from "@/features/configuracion";
import TabExportar from "@/features/admin/components/TabExportar";
import { MargenMinimoCard } from "@/features/configuracion";
import { Hint } from "@/components/shared/Hint";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { AsyncBoundary } from "@/components/shared/states/AsyncBoundary";
import { useDocumentTitle } from "@/hooks/shared";
import { useDirtyGuard } from "@/hooks/shared/useDirtyGuard";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useTabsParam } from "@/hooks/shared/useTabsParam";
import { Alert, AlertDescription } from "@/components/ui/alert";

function AccesoIntegraciones({ role }: { role: Parameters<typeof revisaBanco>[0] }) {
  if (!revisaBanco(role)) return null;
  return <Button asChild variant="outline"><Link to="/configuracion/integraciones">Integraciones</Link></Button>;
}

const TABS_CONFIGURACION = ["empresa", "facturacion", "catalogos", "operaciones", "compras", "comercial", "herramientas"] as const;


function getSaveButtonLabel(isSaving: boolean): string {
  return isSaving ? "Guardando…" : "Guardar Cambios";
}

function ConfiguracionSaveAction({ isSaving, isDirty, onSave }: { isSaving: boolean; isDirty: boolean; onSave: () => void }) {
  return (
    <Hint label={!isDirty ? "No hay cambios pendientes" : undefined}>
      <span className="inline-flex" tabIndex={isSaving || !isDirty ? 0 : undefined}>
        <Button onClick={onSave} disabled={isSaving || !isDirty} loading={isSaving}>
          {!isSaving && <Save className="size-4 mr-2" aria-hidden="true" />}
          {getSaveButtonLabel(isSaving)}
        </Button>
      </span>
    </Hint>
  );
}

function AvisoCambioRemoto({ visible, guardando, recargar }: { visible: boolean; guardando: boolean; recargar: () => void }) {
  if (!visible) return null;
  return (
    <Alert variant="info">
      <AlertDescription className="flex flex-wrap items-center gap-3">
        La configuración guardada cambió. Tu captura sigue disponible.
        <Button type="button" size="sm" variant="outline" disabled={guardando} onClick={recargar}>
          Descartar cambios y recargar
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export default function Configuracion() {
  useDocumentTitle("Configuración");
  const {
    s, set, isLoading, isError, refetch, isSaving, isDirty, handleSave, cambioRemoto, recargarGuardada,
  } = useConfiguracionState();
  const { isAdmin, canEmitirFactura, role } = usePermissions();
  const { guardDialog } = useDirtyGuard(isAdmin && isDirty && !isSaving, true);
  const { activeTab: tab, setActiveTab: setTab } = useTabsParam(
    isAdmin ? TABS_CONFIGURACION : ["facturacion"],
    isAdmin ? "empresa" : "facturacion",
  );

  // P1-1: antes un fallo dejaba el esqueleto para siempre. Ahora hay error + retry.
  if (isLoading || isError) {
    return (
      <PageContainer>
        <PageHeader title="Configuración" description="Parámetros generales del sistema" />
        <AsyncBoundary
          isLoading={isLoading}
          isError={isError}
          onRetry={refetch}
          skeleton={<ListSkeleton rows={4} />}
          errorTitle="No se pudo cargar la configuración"
        >
          {null}
        </AsyncBoundary>
      </PageContainer>
    );
  }


  const mostrarGuardar = isAdmin && tab === "empresa";

  return (
    <PageContainer>
      {guardDialog}
      <PageHeader
        title="Configuración"
        description="Parámetros generales del sistema"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <AccesoIntegraciones role={role} />
            {mostrarGuardar ? (
              <ConfiguracionSaveAction isSaving={isSaving} isDirty={isDirty} onSave={handleSave} />
            ) : null}
          </div>
        )}
      />

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList variant="seccion" className="flex-wrap h-auto gap-1">
          {isAdmin && (
            <TabsTrigger variant="seccion" value="empresa" className="gap-1.5"><Building2 className="h-3.5 w-3.5" aria-hidden="true" /> Empresa</TabsTrigger>
          )}
          <TabsTrigger variant="seccion" value="facturacion" className="gap-1.5"><Receipt className="h-3.5 w-3.5" aria-hidden="true" /> Facturación</TabsTrigger>
          {isAdmin && (
            <>
              <TabsTrigger variant="seccion" value="catalogos" className="gap-1.5"><Anchor className="h-3.5 w-3.5" aria-hidden="true" /> Catálogos</TabsTrigger>
              <TabsTrigger variant="seccion" value="operaciones" className="gap-1.5"><Scale className="h-3.5 w-3.5" aria-hidden="true" /> Operaciones</TabsTrigger>
              <TabsTrigger variant="seccion" value="compras" className="gap-1.5"><ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" /> Compras</TabsTrigger>
              <TabsTrigger variant="seccion" value="comercial" className="gap-1.5"><TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> Comercial</TabsTrigger>
              <TabsTrigger variant="seccion" value="herramientas" className="gap-1.5"><Wrench className="h-3.5 w-3.5" aria-hidden="true" /> Herramientas</TabsTrigger>
            </>
          )}
        </TabsList>

        {isAdmin && (
          <TabsContent value="empresa" className="space-y-4">
            <OrgInfoCard />
            <AvisoCambioRemoto visible={cambioRemoto} guardando={isSaving} recargar={recargarGuardada} />
            <TabEmpresa
              nombre={s.nombre} setNombre={set("nombre")}
              subtitulo={s.subtitulo} setSubtitulo={set("subtitulo")}
              rfc={s.rfc} setRfc={set("rfc")}
              direccion={s.direccion} setDireccion={set("direccion")}
              email={s.email} setEmail={set("email")}
              telefono={s.telefono} setTelefono={set("telefono")}
              onVerPerfilFiscal={canEmitirFactura ? () => setTab("facturacion") : undefined}
            />
          </TabsContent>
        )}
        <TabsContent value="facturacion">
          <TabFacturacion />
        </TabsContent>
        {isAdmin && (
          <>
            <TabsContent value="catalogos"><TabCatalogos /></TabsContent>
            <TabsContent value="operaciones" className="space-y-4"><MargenMinimoCard /><TabOperaciones /></TabsContent>
            <TabsContent value="compras"><TabCompras /></TabsContent>
            <TabsContent value="comercial"><TabComercial /></TabsContent>
            <TabsContent value="herramientas"><TabExportar /></TabsContent>
          </>
        )}
      </Tabs>
    </PageContainer>
  );
}
