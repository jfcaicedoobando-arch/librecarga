/**
 * Página Presupuesto: 3 tabs (Captura, Vs Real, Configuración).
 */
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/PageHeader";
import { TabCaptura, TabVsReal, TabCategorias } from "@/features/presupuesto";
import { PageContainer } from "@/components/shared/PageContainer";
import { ProfitSubNav } from "@/features/profit/components/ProfitSubNav";
import { usePresupuestoTabUrl } from "@/features/presupuesto/hooks/usePresupuestoTabUrl";
import { ymMx } from "@/lib/date/mx";

export default function ProfitPresupuesto() {
  const [anio, setAnio] = useState(() => Number(ymMx().slice(0, 4)));
  const { tab, setTab } = usePresupuestoTabUrl();

  return (
    <PageContainer>
      <PageHeader
        title="Presupuesto vs Real"
        description="Control mensual de gasto de administración por categoría."
        tabs={<ProfitSubNav />}
      />
      <Tabs value={tab} onValueChange={setTab} className="space-y-3">
        <TabsList>
          <TabsTrigger value="captura">Captura</TabsTrigger>
          <TabsTrigger value="vs-real">Vs Real</TabsTrigger>
          <TabsTrigger value="config">Configuración</TabsTrigger>
        </TabsList>
        <TabsContent value="captura"><TabCaptura anio={anio} onAnioChange={setAnio} /></TabsContent>
        <TabsContent value="vs-real"><TabVsReal /></TabsContent>
        <TabsContent value="config"><TabCategorias /></TabsContent>
      </Tabs>
    </PageContainer>
  );
}
