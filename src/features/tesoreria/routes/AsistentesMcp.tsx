import { LecturasMcp } from "../components/mcp/LecturasMcp";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useAuth } from "@/lib/contexts/AuthContext";
import { ConexionesMcp } from "../components/mcp/ConexionesMcp";

export default function AsistentesMcp() {
  useDocumentTitle("Asistentes de IA y MCP");
  const { organizationId: org } = useOrgActiva();
  const { user } = useAuth();
  return (
    <PageContainer finance>
      <PageHeader title="Asistentes de IA y MCP" description="Administra las conexiones de la empresa activa."
        actions={<Button asChild variant="outline"><Link to="/tesoreria/conciliacion?mcp=bandeja">Ir a propuestas de IA</Link></Button>} />
      {org && user ? <div className="lc-workspace" key={org + "/" + user.id}>
        <ConexionesMcp sesion={{ org, persona: user.id }} />
        <LecturasMcp sesion={{ org, persona: user.id }} />
      </div> : <p>Selecciona una empresa.</p>}
    </PageContainer>
  );
}
