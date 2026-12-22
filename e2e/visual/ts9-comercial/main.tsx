import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { syncActiveOrganizationScope } from "@/lib/auth/authOperationScope";
import { setAuthSnapshot } from "@/lib/auth/authSnapshot";
import Preview from "@/features/dev/routes/PdfPreviewCotizacion";
import { OportunidadLineageCard } from "@/features/crm/components/LineageCard";
import { Broker, Expedientes, Cotizar, Tarifas } from "./Comercial";
import { Operacion, Avisos, Portal } from "./Operacion";

const path = window.location.hash.slice(1);
const role = path === "/broker" ? "broker" : path === "/agente" ? "agente_carga" : path === "/portal" ? "cliente" : "admin_org";
const user = { userId: role + "-qa", organizationId: "org-a" };
setAuthSnapshot({ ...user, email: null, organizationName: null, role, effectiveRole: role });
syncActiveOrganizationScope(user);
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}><TooltipProvider><MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/expedientes" element={<Expedientes />} />
      <Route path="/broker" element={<Broker />} />
      <Route path="/agente" element={<Tarifas />} />
      <Route path="/crm" element={<OportunidadLineageCard oportunidadId="op-a" leadId={null} />} />
      <Route path="/cotizaciones/cot-a" element={<Cotizar />} />
      <Route path="/dev/pdf-preview/cotizacion/:id" element={<Preview />} />
      <Route path="/embarques/emb-a" element={<Operacion />} />
      <Route path="/portal" element={<Portal />} />
      <Route path="/portal/embarques/:id" element={<h1>Seguimiento del embarque</h1>} />
      <Route path="/avisos" element={<Avisos />} />
    </Routes>
  </MemoryRouter></TooltipProvider></QueryClientProvider>
);
