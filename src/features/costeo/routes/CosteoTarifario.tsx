/** Tarifario: tarifas vigentes, cargos FOB y cargos locales de revalidación. */
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { esRolPricing } from "@/features/crm/services/pricing/permisosPricing";
import { TarifasBaseTab } from "@/features/costeo/tarifario/TarifasBaseTab";
import { CargosTab } from "@/features/costeo/tarifario/CargosTab";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";

export default function CosteoTarifario() {
  useDocumentTitle("Tarifario");
  const { effectiveRole } = useAuth();
  const { organizationId } = useOrganization();
  const puedeEditar = esRolPricing(effectiveRole);

  return (
    <PageContainer>
      <PageHeader title="Tarifario" description="Tarifas vigentes disponibles al instante para las solicitudes de pricing." />
      <Tabs defaultValue="tarifas">
        <TabsList variant="seccion" className="max-w-full">
          <TabsTrigger variant="seccion" value="tarifas">Tarifas (Puertos base)</TabsTrigger>
          <TabsTrigger variant="seccion" value="fob">Cargos FOB de agentes</TabsTrigger>
          <TabsTrigger variant="seccion" value="locales" className="min-w-0 whitespace-normal text-left">
            Cargos locales en México (revalidación)
          </TabsTrigger>
        </TabsList>
        <TabsContent value="tarifas"><TarifasBaseTab puedeEditar={puedeEditar} organizationId={organizationId} /></TabsContent>
        <TabsContent value="fob"><CargosTab tipo="fob" orgId={organizationId} puedeEditar={puedeEditar} /></TabsContent>
        <TabsContent value="locales"><CargosTab tipo="locales" orgId={organizationId} puedeEditar={puedeEditar} /></TabsContent>
      </Tabs>
    </PageContainer>
  );
}
