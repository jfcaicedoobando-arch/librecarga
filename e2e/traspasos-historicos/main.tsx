import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RevisarEvidencia } from "@/features/tesoreria/components/RevisarEvidencia";
import { cuenta, linea, moneda, cierre } from "./fixture";
import "../visual/index.css";

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={new QueryClient()}>
      <RevisarEvidencia cuenta={cuenta} datos={{ filas: [linea], movimientos: [], moneda, cierre }}
        linea={linea} ocupado={false} enviar={() => { throw new Error("Acción ajena al traspaso"); }} />
    </QueryClientProvider>
  </BrowserRouter>,
);
