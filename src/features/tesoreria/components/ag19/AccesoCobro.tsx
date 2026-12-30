import { Button } from "@/components/ui/button";
import { elegible, type Apunte, type Linea } from "../../domain/evidencia";
import { coincidenciasAbono } from "../../domain/identificarApunte";
import type { AbrirRevision } from "../ApuntesExcluidos";

type Props = {
  abrir: AbrirRevision;
  linea: Linea;
  movimientos: Apunte[];
};

function reutilizable(m: Apunte) {
  return elegible(m) && !m.aplicado && m.tipoRegistro === "otro" && !m.cobros;
}

export function AccesoCobro({ abrir, linea, movimientos }: Props) {
  const candidatos = coincidenciasAbono(linea, movimientos);
  const apunte = candidatos[0];
  if (candidatos.length > 1 || (apunte && (apunte.fecha !== linea.fecha || !reutilizable(apunte)))) return null;
  return <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal"
    onClick={() => abrir(apunte)}>
    {apunte ? "Revisar cobro del ERP anterior con este apunte" : "Cobro del ERP anterior"}
  </Button>;
}
