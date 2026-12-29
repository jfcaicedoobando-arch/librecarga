import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, useSearchParams } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EvidenciaCuenta } from "@/features/tesoreria/components/BandejaEvidencia";
import { useNavegacionBancaria } from "@/features/tesoreria/hooks/useNavegacionBancaria";
import { cuenta, otraPropuesta } from "./fixture";
import "../visual/index.css";

export function BandejaEnsayo() {
  const [params] = useSearchParams();
  const mes = params.get("mes")!;
  const linea = params.get("linea") ?? undefined;
  const navegacion = useNavegacionBancaria(cuenta, mes, linea);
  const otra = new URLSearchParams(params);
  if (otraPropuesta) otra.set("fx", otraPropuesta);
  return (
    <>
      {navegacion.guardDialog}
      {otraPropuesta && <Link to={"?" + otra}>Abrir otra propuesta del ensayo</Link>}
      <EvidenciaCuenta permiso cuenta={cuenta} periodo={mes} linea={linea} navegacion={navegacion} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={new QueryClient()}>
      <BandejaEnsayo />
    </QueryClientProvider>
  </BrowserRouter>,
);
