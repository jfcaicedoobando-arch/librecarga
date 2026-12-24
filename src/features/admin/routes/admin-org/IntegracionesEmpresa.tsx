import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";

export default function IntegracionesEmpresa() {
  useDocumentTitle("Integraciones");
  const { role } = usePermissions();
  return (
    <PageContainer>
      <PageHeader title="Integraciones" description="Conexiones disponibles para la empresa activa." />
      <div className="grid gap-4 md:grid-cols-2">
        {role && hasRouteAccess("/contabilidad/librepaq", role) && (
          <section className="space-y-2 rounded-md border p-4">
            <SectionHeading>LibrePaq</SectionHeading>
            <p>Consulta el vínculo contable de la empresa.</p>
            <Button asChild variant="outline"><Link to="/contabilidad/librepaq">Abrir integración con LibrePaq</Link></Button>
          </section>
        )}
        <section className="space-y-2 rounded-md border p-4">
          <SectionHeading>Asistentes de IA y MCP</SectionHeading>
          <p>Emite, renueva y revoca las claves de acceso de tus asistentes.</p>
          <Button asChild variant="outline"><Link to="/configuracion/integraciones/mcp">Administrar asistentes</Link></Button>
        </section>
      </div>
    </PageContainer>
  );
}
