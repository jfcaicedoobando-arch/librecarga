import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ShieldCheck, UserPlus } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import NuevoUsuarioDialog from "@/features/admin/components/usuario/NuevoUsuarioDialog";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { DetailTabLabel } from "@/components/shared/DetailTabLabel";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import {
  useUsuarios,
  useUsuariosPortalCliente,
  useUsuariosPortalAgente,
} from "@/features/admin/hooks/usuario";
import { UsuariosInternosTab } from "./UsuariosInternosTab";
import { PortalUsuariosTab } from "./PortalUsuariosTab";
import { BrokersTab } from "@/features/admin/components/brokers/BrokersTab";
import { useDocumentTitle } from "@/hooks/shared";
import { useTabsParam } from "@/hooks/shared/useTabsParam";

const TABS_USUARIOS = ["internos", "cliente", "agente", "brokers"] as const;

export default function Usuarios() {
  useDocumentTitle('Gestión de usuarios');
  const [dialogOpen, setDialogOpen] = useState(false);
  const { activeTab: tab, setActiveTab: setTab } = useTabsParam(TABS_USUARIOS, "internos");

  // U-05: cada listado invoca la edge function `user-management`, que recorre el
  // directorio de auth. Sólo se consulta la pestaña activa para no pagar tres
  // recorridos completos en cada visita a la página.
  const usuariosQ = useUsuarios({ enabled: tab === "internos" });
  const portalClienteQ = useUsuariosPortalCliente({ enabled: tab === "cliente" });
  const portalAgenteQ = useUsuariosPortalAgente({ enabled: tab === "agente" });
  const internos = usuariosQ.data ?? [];
  const portalCliente = portalClienteQ.data ?? [];
  const portalAgente = portalAgenteQ.data ?? [];

  return (
    <PageContainer>
      <PageHeader
        icon={<ShieldCheck className="h-6 w-6 text-accent" />}
        title="Gestión de usuarios"
        description="Administra usuarios internos y accesos a los portales de clientes y agentes."
        actions={
          tab === "internos" ? (
            <Button onClick={() => setDialogOpen(true)}>
              <UserPlus className="size-4" />
              Nuevo Usuario
            </Button>
          ) : null
        }
      />

      <NuevoUsuarioDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onCreated={() => {
          /* invalidación automática vía useCreateUser */
        }}
      />

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList variant="seccion" className="flex-wrap h-auto gap-1">
          <TabsTrigger variant="seccion" value="internos">
            <DetailTabLabel count={tab === "internos" ? internos.length : undefined}>Internos</DetailTabLabel>
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="cliente">
            <DetailTabLabel count={tab === "cliente" ? portalCliente.length : undefined}>Portal Cliente</DetailTabLabel>
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="agente">
            <DetailTabLabel count={tab === "agente" ? portalAgente.length : undefined}>Portal Agente</DetailTabLabel>
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="brokers">
            <DetailTabLabel>Brokers</DetailTabLabel>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="internos">
          <CargaGuard isLoading={usuariosQ.isLoading} isError={usuariosQ.isError} onRetry={() => void usuariosQ.refetch()}
            errorTitle="No se pudo cargar el listado de usuarios" errorDescription="Revisa tu conexión y vuelve a intentar.">
            <UsuariosInternosTab />
          </CargaGuard>
        </TabsContent>

        <TabsContent value="cliente">
          <CargaGuard isLoading={portalClienteQ.isLoading} isError={portalClienteQ.isError} onRetry={() => void portalClienteQ.refetch()}
            errorTitle="No se pudo cargar el listado de usuarios" errorDescription="Revisa tu conexión y vuelve a intentar.">
            <PortalUsuariosTab tipo="cliente" />
          </CargaGuard>
        </TabsContent>

        <TabsContent value="agente">
          <CargaGuard isLoading={portalAgenteQ.isLoading} isError={portalAgenteQ.isError} onRetry={() => void portalAgenteQ.refetch()}
            errorTitle="No se pudo cargar el listado de usuarios" errorDescription="Revisa tu conexión y vuelve a intentar.">
            <PortalUsuariosTab tipo="agente" />
          </CargaGuard>
        </TabsContent>

        <TabsContent value="brokers">
          <BrokersTab />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}
