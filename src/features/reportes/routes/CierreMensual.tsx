/**
 * Reporte de Cierre Mensual (proyección de facturación del mes).
 * Antes vivía como tab 6 dentro de /facturacion. Movido a /reportes/cierre-mensual
 * en v13.92.0 porque es un reporte, no una bandeja transaccional.
 */
import { PageHeader } from "@/components/shared/PageHeader";
import { MargenServicio } from "@/features/embarques";
import { TabProyeccion } from "@/features/facturacion";
import { PageContainer } from "@/components/shared/PageContainer";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";

export default function CierreMensual() {
  useDocumentTitle("Cierre mensual");
  return (
    <PageContainer>
      <PageHeader
        title="Cierre mensual"
        description="Proyección de facturación por mes seleccionado, con base en la ETA de los embarques"
      />
      <MargenServicio />
      <TabProyeccion />
    </PageContainer>
  );
}
