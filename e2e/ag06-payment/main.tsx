import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RevisarEvidencia } from "@/features/tesoreria/components/RevisarEvidencia";
import { cuenta, linea } from "./fixture";
import "../visual/index.css";

const datos = { filas: [linea], movimientos: [], moneda: "USD", cierre: null };
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={new QueryClient()}>
      <RevisarEvidencia cuenta={cuenta} datos={datos} linea={linea} ocupado={false}
        enviar={() => { throw new Error("Acción fuera del escenario"); }} />
    </QueryClientProvider>
  </BrowserRouter>,
);
