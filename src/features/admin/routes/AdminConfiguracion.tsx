import { useState } from "react";
import { Settings, CreditCard, Shield, BookOpen } from "lucide-react";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import { Separator } from "@/components/ui/separator";
import TabPlanes from "@/features/admin/components/TabPlanes";
import TabSeguridadGlobal from "@/features/admin/components/TabSeguridadGlobal";
import TabCatalogosGlobales from "@/features/admin/components/TabCatalogosGlobales";
import ConfigOrganizacion from "@/features/admin/components/ConfigOrganizacion";

import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { useDocumentTitle } from "@/hooks/shared";

export default function AdminConfiguracion() {
  useDocumentTitle("Configuración Global");
  const [tab, setTab] = useState("seguridad");
  return (
    <PageContainer>
      <PageHeader
        icon={<Settings className="h-6 w-6 text-accent" />}
        title="Configuración global"
        description="Parámetros globales de la plataforma que aplican a todas las organizaciones."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <ScrollableTabsList activeValue={tab} variant="seccion" className="flex-nowrap">
          <TabsTrigger variant="seccion" value="seguridad" className="gap-1.5">
            <Shield className="h-3.5 w-3.5" /> Seguridad
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="planes" className="gap-1.5">
            <CreditCard className="h-3.5 w-3.5" /> Planes
          </TabsTrigger>
          <TabsTrigger variant="seccion" value="catalogos" className="gap-1.5">
            <BookOpen className="h-3.5 w-3.5" /> Catálogos
          </TabsTrigger>
        </ScrollableTabsList>

        <TabsContent value="seguridad" className="mt-6">
          <TabSeguridadGlobal />
        </TabsContent>

        <TabsContent value="planes" className="mt-6">
          <TabPlanes />
        </TabsContent>

        <TabsContent value="catalogos" className="mt-6">
          <TabCatalogosGlobales />
        </TabsContent>
      </Tabs>


      <Separator />

      <ConfigOrganizacion />
    </PageContainer>
  );
}
