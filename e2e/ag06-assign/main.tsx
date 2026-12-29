import { createRoot } from "react-dom/client";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router";
import FacturaProveedorDetalle from "@/features/cxp/routes/FacturaProveedorDetalle";
import "../visual/index.css";

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <BrowserRouter>
      <Routes>
        <Route path="/compras/facturas/:id" element={<FacturaProveedorDetalle />} />
      </Routes>
    </BrowserRouter>
  </QueryClientProvider>,
);
