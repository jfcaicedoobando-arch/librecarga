import { createRoot } from "react-dom/client";
import { BrowserRouter, useSearchParams, Link } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EvidenciaCuenta } from "@/features/tesoreria/components/BandejaEvidencia";
import { useNavegacionBancaria } from "@/features/tesoreria/hooks/useNavegacionBancaria";
import { datosCuenta, segunda } from "./fixture";
import "../visual/index.css";

export function Banco() {
  const [params] = useSearchParams();
  const cuenta = datosCuenta.id;
  const mes = params.get("mes")!;
  const linea = params.get("linea")!;
  const nueva = new URLSearchParams(params);
  nueva.set("ag19", segunda);
  const navegacion = useNavegacionBancaria(cuenta, mes, linea);
  return <>
    {navegacion.guardDialog}
    <Link to={"?" + nueva}>Abrir otra propuesta del ensayo</Link>
    <EvidenciaCuenta permiso cuenta={cuenta} datosCuenta={datosCuenta} periodo={mes} linea={linea} navegacion={navegacion}
      captura={() => <button type="button">Crear movimiento manual</button>} />
  </>;
}

createRoot(document.getElementById("root")!).render(
  <BrowserRouter><QueryClientProvider client={new QueryClient()}>
    <Banco />
  </QueryClientProvider></BrowserRouter>,
);
