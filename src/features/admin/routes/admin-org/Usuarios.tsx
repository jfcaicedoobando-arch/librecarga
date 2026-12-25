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

  // Sólo la pestaña activa consulta datos; la red de seguridad usa el estado
  // de esa consulta activa.
  const activeQuery =
    tab === "internos" ? usuariosQ : tab === "cliente" ? portalClienteQ : tab === "agente" ? portalAgenteQ : null;

  return (
    <PageContainer>
      <PageHeader
        icon={<ShieldCheck className="h-6 w-6 text-accent" />}
        title="Gestión de usuarios"
        description="Administra usuarios internos y accesos a los portales de clientes y agentes."
        actions={
          tab === "internos" ? (
            <Button onClick={() => setDialogOpen(true)}>
              <UserPlus className="h-4 w-4" />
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

      <CargaGuard
        isLoading={activeQuery?.isLoading ?? false}
        isError={activeQuery?.isError ?? false}
        onRetry={() => void activeQuery?.refetch()}
        errorTitle="No se pudo cargar el listado de usuarios"
        errorDescription="Revisa tu conexión y vuelve a intentar."
      >
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList variant="seccion">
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
          <UsuariosInternosTab />
        </TabsContent>

        <TabsContent value="cliente">
          <PortalUsuariosTab tipo="cliente" />
        </TabsContent>

        <TabsContent value="agente">
          <PortalUsuariosTab tipo="agente" />
        </TabsContent>

        <TabsContent value="brokers">
          <BrokersTab />
        </TabsContent>
      </Tabs>
      </CargaGuard>
    </PageContainer>
  );
}
