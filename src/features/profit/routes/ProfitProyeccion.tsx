import { PageHeader } from "@/components/shared/PageHeader";
import { TabProyeccion } from "@/features/facturacion";
import { PageContainer } from "@/components/shared/PageContainer";
import { ProfitSubNav } from "@/features/profit/components/ProfitSubNav";

export default function ProfitProyeccion() {
  return (
    <PageContainer>
      <PageHeader
        title="Proyección de Facturación"
        description="Cuánto vas a facturar este mes según los ETA de los embarques"
        tabs={<ProfitSubNav />}
      />
      <TabProyeccion />
    </PageContainer>
  );
}

