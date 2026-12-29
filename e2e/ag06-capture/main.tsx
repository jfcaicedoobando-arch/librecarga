import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PropuestaFacturaBuzon } from "@/features/bandejas/components/PropuestaFacturaBuzon";
import { BuzonEntrantesKpis } from "@/features/bandejas/components/BuzonEntrantesKpis";
import "../visual/index.css";

const router = createBrowserRouter([{
  path: "/compras/buzon",
  element: <>
    <PropuestaFacturaBuzon abrirArchivo={async () => { throw new Error("No descargar archivos en el ensayo"); }} />
    <BuzonEntrantesKpis total={1} atrasados={0} sinXml={0} onChip={() => undefined} />
  </>,
}]);
createRoot(document.getElementById("root")!).render(
  <TooltipProvider>
    <QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>
  </TooltipProvider>,
);
